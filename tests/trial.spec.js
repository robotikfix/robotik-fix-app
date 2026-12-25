const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://api-hq.robotikfix.com';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  const F = await mk('http://localhost:8080/fleet/', 'TRIAL');
  await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await step('plain link opens the 4-day test drive welcome (no code)', async () => {
    if(!(await F.isVisible('#flTrial.on'))) throw new Error('no welcome screen');
    const t = await F.textContent('#flTrial'); if(!t.includes('4-day test drive')) throw new Error(t.slice(0, 200));
    await c(F, '#twGo'); if(!(await F.isVisible('#twGo'))) throw new Error('started without details');
  });
  await step('start: sample fleet loaded, banner shows days left, Robotik Fix gets the lead', async () => {
    await F.fill('#twCo', 'Ikeja Logistics'); await F.fill('#twName', 'Bola Ade'); await F.fill('#twPh', '08035550000'); await F.selectOption('#twN', '21–50'); await c(F, '#twGo'); if(!(await F.isVisible('#twGo'))) throw new Error('started without accepting the terms'); await F.check('#twTerms'); if(await F.isChecked('#twConsent')) throw new Error('contact box ticked in advance'); await F.check('#twConsent'); await c(F, '#twGo'); await F.waitForTimeout(1200);
    if(await F.isVisible('#flTrial.on')) throw new Error('overlay still open');
    const n = await F.evaluate(() => [RF.Store.list('truck').length, RF.Store.list('ffuel').length, RF.isGrounded(RF.Store.list('truck').find(t => t.fleetNo === 'RF-001').id)]); if(n[0] !== 5 || n[1] < 40 || !n[2]) throw new Error(JSON.stringify(n));
    const bar = await F.textContent('#flTrialBar'); if(!/4 days left/.test(bar)) throw new Error(bar);
    const lead = mock.porders.find(o => o.data.trial); if(!lead || lead.garage !== 'Ikeja Logistics' || lead.data.contactPhone !== '08035550000' || !/21–50/.test(lead.data.vehicles)) throw new Error(JSON.stringify(mock.porders).slice(0, 300));
    const home = await F.textContent('#view-home'); if(!home.includes('IMMEDIATE MANAGEMENT ATTENTION') || !home.includes('RF-001')) throw new Error('dashboard not showing sample alerts');
    await F.screenshot({path:'/tmp/trial-home.png'});
  });
  await step('putting the phone clock back does not add days', async () => {
    const r = await F.evaluate(() => { localStorage.setItem('rf3_trial_seen', String(Date.now() + 2 * 864e5)); return RF.trialState().daysLeft; }); if(r !== 2) throw new Error('days left ' + r);
    await F.evaluate(() => localStorage.setItem('rf3_trial_seen', String(Date.now())));
  });
  await step('after 4 days the app locks; records are kept', async () => {
    await F.evaluate(() => { localStorage.setItem('rf3_trial_start', String(Date.now() - 4.2 * 864e5)); }); await F.reload(); await F.waitForTimeout(1500);
    if(!(await F.isVisible('#flTrial.on'))) throw new Error('not locked'); const t = await F.textContent('#flTrial'); if(!t.includes('test drive has ended') || !t.includes('records are still here')) throw new Error(t.slice(0, 200));
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(300); if(!(await F.isVisible('#tcCode'))) throw new Error('could leave the lock screen');
    const n = await F.evaluate(() => RF.Store.list('truck').length); if(n !== 5) throw new Error('records lost ' + n);
    await F.screenshot({path:'/tmp/trial-lock.png'});
  });
  await step('a valid fleet code unlocks and keeps everything; wrong code refused', async () => {
    await F.fill('#tcCode', 'RF-WRONG123'); await c(F, '#tcGo'); await F.waitForTimeout(500); if(!(await F.isVisible('#tcCode'))) throw new Error('wrong code accepted');
    mock.pkeys.push({code:'RF-IKEJA001', garage:'Ikeja Logistics', kind:'fleet', active:true, created_at:new Date().toISOString()});
    await F.fill('#tcCode', 'rf-ikeja001'); await c(F, '#tcGo'); await F.waitForTimeout(800);
    if(await F.isVisible('#flTrial.on')) throw new Error('still locked'); const r = await F.evaluate(() => [RF.trialState().state, RF.Store.list('truck').length]); if(r.join() !== 'licensed,5') throw new Error(r);
  });
  await step('the sample fleet can be removed from Setup', async () => {
    await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); RF.Store.put('truck', {plate:'MY 1', fleetNo:'OWN-1', type:'Car', status:'active'}); window.showTab('sync'); }); await F.waitForTimeout(500);
    await c(F, '#fdRemove'); await F.waitForTimeout(500);
    const r = await F.evaluate(() => [RF.Store.list('truck').map(t => t.plate).join(), RF.Store.list('ffuel').length, RF.Store.list('fincident').length]); if(JSON.stringify(r) !== JSON.stringify(['MY 1', 0, 0])) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
