const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  // ---- Robotik Fix (HQ) signs in and publishes trade prices
  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await step('HQ connects (real URL routed to mock) as admin', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun Osokoya'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret1'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    if(await R.isVisible('#rfLogin')) throw new Error('login visible');
    const h = await R.textContent('#syncStatus'); if(!/admin/.test(h)) throw new Error(h);
    const tabs = await R.$$eval('.tabs button', b => b.map(x => x.textContent).join('|')); if(!tabs.includes('Partners')) throw new Error(tabs);
  });

  await step('HQ creates an advert with a picture in Partners', async () => {
    await R.evaluate(() => showTab('partners')); await R.waitForTimeout(800);
    if(!(await R.isVisible('#adNew'))) throw new Error('no advert card');
    await c(R, '#adNew'); await R.fill('#adT', '20% off brake disc skimming'); await R.fill('#adB', 'This week only. Free pickup in Lekki.'); await R.fill('#adP', '₦5,200 per disc'); await R.fill('#adC', 'Book pickup');
    await R.setInputFiles('#adI', {name:'p.png', mimeType:'image/png', buffer:require('fs').readFileSync(require('path').resolve(__dirname, '..') + '/icons/icon-192.png')}); await R.waitForTimeout(500);
    if(!(await R.$('#adPrev img'))) throw new Error('no preview picture');
    await c(R, '#adSave'); await R.waitForTimeout(800);
    if(mock.adverts.length !== 1 || !mock.adverts[0].image || mock.adverts[0].price !== '₦5,200 per disc') throw new Error(JSON.stringify(mock.adverts.map(a => a.title)));
    await R.evaluate(() => document.getElementById('rfAdsCard').scrollIntoView()); await R.screenshot({path:__dirname + '/shots/ad-hq.png'}); const t = await R.textContent('#rfAdsCard'); if(!t.includes('Running') || !t.includes('0 views')) throw new Error(t);
  });
  await step('HQ adds a second advert for code holders only (bad link refused)', async () => {
    await c(R, '#adNew'); await R.fill('#adT', 'New 3D aligner — free check'); await R.fill('#adL', 'http://bad.example'); await c(R, '#adSave');
    if(mock.adverts.length !== 1) throw new Error('http link accepted');
    await R.fill('#adL', 'https://robotikfix.github.io'); await R.selectOption('#adA', 'verified'); await R.fill('#adR', '5'); await c(R, '#adSave'); await R.waitForTimeout(700);
    if(mock.adverts.length !== 2) throw new Error('second advert not saved');
  });
  const P = await mk('http://localhost:8080/partner/index.html', 'PARTNER');
  await step('partner app shows the floating offer on Home (code-only advert hidden)', async () => {
    await P.evaluate(() => showTab('home')); await P.evaluate(() => RF.fetchAds()); await P.waitForTimeout(600);
    if(!(await P.isVisible('#rfAd .rf-ad-card'))) throw new Error('no box');
    const t = await P.textContent('#rfAd'); if(!t.includes('20% off brake disc skimming') || !t.includes('₦5,200') || t.includes('aligner')) throw new Error(t);
    await P.waitForTimeout(500); await P.screenshot({path:__dirname + '/shots/ad-box.png'}); if(mock.adverts[0].views !== 1) throw new Error('views ' + mock.adverts[0].views);
    await P.evaluate(() => showTab('home')); await P.waitForTimeout(300); if(mock.adverts[0].views !== 1) throw new Error('view counted twice in a day');
  });
  await step('box hidden while editing a document, back on Home', async () => {
    await P.evaluate(() => showTab('doc')); await P.waitForTimeout(200); if(await P.isVisible('#rfAd')) throw new Error('shown on document screen');
    await P.evaluate(() => showTab('home')); await P.waitForTimeout(200); if(!(await P.isVisible('#rfAd'))) throw new Error('not back');
  });
  await step('tap offer → details → WhatsApp with the offer, tap counted', async () => {
    await c(P, '#rfAd .rf-ad-card'); if(!(await P.isVisible('#adWa'))) throw new Error('no details');
    if(await P.isVisible('#rfAd')) throw new Error('box over the details window');
    await P.waitForTimeout(300); await P.screenshot({path:__dirname + '/shots/ad-details.png'}); const txt = await P.textContent('#rfModal'); if(!txt.includes('Free pickup in Lekki') || !txt.includes('Book pickup')) throw new Error(txt);
    await c(P, '#adWa'); await P.waitForTimeout(300);
    const o = await P.evaluate(() => window.__opened.join(' ')); if(!/wa\.me\/2348032516258/.test(o) || !/brake%20disc%20skimming|brake disc skimming/.test(decodeURIComponent(o))) throw new Error(o);
    if(mock.adverts[0].clicks !== 1) throw new Error('clicks ' + mock.adverts[0].clicks);
  });
  await step('minimise to a bubble and reopen', async () => {
    await c(P, '#rfAd .rf-ad-x'); if(!(await P.isVisible('#rfAd .rf-ad-bubble'))) throw new Error('no bubble');
    await c(P, '#rfAd .rf-ad-bubble'); if(!(await P.isVisible('#rfAd .rf-ad-card'))) throw new Error('not reopened');
  });
  await step('verified garage also sees the code-only advert, highest priority first', async () => {
    await P.evaluate(() => { localStorage.setItem('rf3_partner_code', 'RF-TESTCODE'); }); await P.evaluate(() => RF.fetchAds()); await P.waitForTimeout(400);
    const n = await P.evaluate(() => RF.liveAds().map(a => a.title)); if(n.length !== 2 || !/aligner/.test(n[0])) throw new Error(JSON.stringify(n));
    if(!(await P.isVisible('#rfAd .rf-ad-nx'))) throw new Error('no next button');
  });
  await step('hide an offer; pause on HQ removes it everywhere', async () => {
    await c(P, '#rfAd .rf-ad-card'); await c(P, '#adHide'); await P.waitForTimeout(200);
    const left = await P.evaluate(() => RF.liveAds().length); if(left !== 1) throw new Error('left ' + left);
    await R.evaluate(() => showTab('home')); await R.evaluate(() => showTab('partners')); await R.waitForTimeout(900); await c(R, '#rfAdsCard [data-adp="ad-1"]'); await R.waitForTimeout(700);
    await c(R, '#rfAdsCard [data-adp="ad-2"]'); await R.waitForTimeout(700);
    if(mock.adverts.some(a => a.active)) throw new Error('not paused ' + JSON.stringify(mock.adverts.map(a => a.active)));
    await P.evaluate(() => RF.fetchAds()); await P.waitForTimeout(300); if(await P.isVisible('#rfAd')) throw new Error('paused advert still showing');
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
