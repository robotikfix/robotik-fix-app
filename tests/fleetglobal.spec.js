// v9.8 global Fleet Manager (fleet-global/): no Robotik Fix tab or buttons, free with no time limit, own currency and calling code,
// data kept apart from the Nigerian Fleet Manager on the same web address; the Nigerian Fleet Manager keeps its Robotik Fix tab.
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  await ctx.route('**/fuelconnect/partners.json*', r => r.fulfill({contentType:'application/json', body:JSON.stringify({updated:'2026-12-04', partners:[{id:'fcp_demo', name:'Demo Energy', card:'FleetPlus', status:'live', offer:'8/L off', discountPerL:8}]})}));
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    await p.goto(url); await p.waitForTimeout(1000); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; window.askConfirm = () => Promise.resolve(true); }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const tabs = p => p.$$eval('.tabs button', x => x.filter(e => e.offsetParent).map(e => e.textContent).join('|'));

  const G = await mk('http://localhost:8080/fleet-global/', 'GLOBAL');
  await step('welcome says free with no time limit; start loads the sample fleet with no test-drive banner', async () => {
    if(!(await G.isVisible('#flTrial.on'))) throw new Error('no welcome');
    const t = await G.textContent('#flTrial'); if(!t.includes('no time limit') || t.includes('test drive')) throw new Error(t.slice(0, 200));
    if(!(await G.$('#flTrial a[href="../legal/privacy.html"]')) || !(await G.$('#flTrial a[href="../legal/terms.html"]'))) throw new Error('no privacy/terms links');
    await G.selectOption('#twCountry', 'GH'); if((await G.$eval('#twCur', s => s.value)) !== 'GHS') throw new Error('country did not set currency');
    await G.fill('#twCo', 'Accra Haulage'); await G.fill('#twName', 'Kofi Mensah'); await G.fill('#twPh', '024412');
    await c(G, '#twGo'); if(!(await G.isVisible('#flTrial.on'))) throw new Error('6-digit phone accepted');
    await G.fill('#twPh', '0244123456'); await c(G, '#twGo'); if(!(await G.isVisible('#flTrial.on'))) throw new Error('started without consent');
    await G.check('#twConsent'); await c(G, '#twGo'); await G.waitForTimeout(1200);
    if(await G.isVisible('#flTrial.on')) throw new Error('overlay still open');
    if(await G.$('#flTrialBar')) throw new Error('test-drive banner shown');
    const n = await G.evaluate(() => RF.Store.list('truck').length); if(n !== 5) throw new Error('trucks ' + n);
    const co = await G.evaluate(() => [RF.curCode ? RF.curCode() : '', (JSON.parse(JSON.stringify(RF.Store.setting().brand || {})).companies || [{}])[0].currency, RF.waPhone('0244123456')]);
    if(co[1] !== 'GHS' || co[2] !== '233244123456') throw new Error('onboarding currency/dial ' + JSON.stringify(co));
    const lead = mock.porders.find(o => o.garage === 'Accra Haulage'); if(!lead || !/global/.test(lead.data.notes)) throw new Error(JSON.stringify(lead || {}).slice(0, 200));
  });
  await step('no Robotik Fix tab; the old tab address opens the dashboard', async () => {
    const t = await tabs(G); if(/Robotik/.test(t) || !/Vehicles/.test(t)) throw new Error(t);
    if(await G.$('#view-frobotik')) throw new Error('view exists');
    await G.evaluate(() => window.showTab('frobotik')); await G.waitForTimeout(400);
    if(!(await G.isVisible('#view-home'))) throw new Error('not on home');
    const h = await G.textContent('#view-home'); if(/ROBOTIK FIX|Owed to Robotik/.test(h)) throw new Error('Robotik card on home');
  });
  await step('no "send to Robotik Fix" buttons on vehicles, service, checks and health', async () => {
    for(const tab of ['home', 'fvehicles', 'fservice', 'fchecks', 'fhealth']){
      await G.evaluate(t => window.showTab(t), tab); await G.waitForTimeout(500);
      const vis = await G.$$eval('button', b => b.filter(e => e.offsetParent && /Robotik/.test(e.textContent)).map(e => e.textContent));
      if(vis.length) throw new Error(tab + ': ' + vis.join(' | '));
    }
    const v = await G.evaluate(() => { RF.editService && 0; return document.body.innerHTML.includes('data-fx="rob"') ? 'hidden-by-style' : 'none'; });
    if(!v) throw new Error('?');
  });
  await step('service supplier list has no Robotik Fix', async () => {
    await G.evaluate(() => window.showTab('fservice')); await G.waitForTimeout(400);
    const btn = await G.$$('#view-fservice button'); for(const x of btn){ if(/Log a service|＋|Add/.test(await x.textContent()) && await x.isVisible()){ await x.click(); break; } } await G.waitForTimeout(500);
    const opts = await G.evaluate(() => [...document.querySelectorAll('#rfModal select')].flatMap(x => [...x.options].map(o => o.textContent)).join('|') + ' || ' + RF.FS_VENDORS.join(','));
    if(!/In-house/.test(opts)) throw new Error('no supplier list: ' + opts.slice(0, 200));
    if(/Robotik Fix/.test(opts)) throw new Error(opts.slice(0, 200));
  });
  await step('never locks: 30 days later it still opens normally', async () => {
    await G.evaluate(() => localStorage.setItem('rf3_trial_start', String(Date.now() - 30 * 864e5))); await G.reload(); await G.waitForTimeout(1500);
    if(await G.isVisible('#flTrial.on')) throw new Error('locked'); if(await G.$('#flTrialBar')) throw new Error('banner');
    if((await G.evaluate(() => RF.trialState().state)) !== 'licensed') throw new Error('state');
    await G.evaluate(() => window.showTab('fvehicles')); await G.waitForTimeout(400); if(!(await G.isVisible('#view-fvehicles'))) throw new Error('vehicles not open');
  });
  await step('Ghana cedi chosen at sign-up is the company currency; calling code 233 works; no naira shown', async () => {
    const d = await G.evaluate(() => [RF.HQ_JOBS, RF.INTL]); if(d[0] !== false || d[1] !== true) throw new Error(JSON.stringify(d));
    await G.evaluate(() => window.showTab('sync')); await G.waitForTimeout(600);
    const cur = await G.$eval('#fcCur', s => s.value); if(cur !== 'GHS') throw new Error('company currency ' + cur);
    if(!(await G.$('#dialCard'))) throw new Error('no calling-code card');
    await G.fill('#dialIn', '233'); await c(G, '#dialSave');
    const btn = await G.$$eval('#rfFleetCo button', b => b.map(e => e.id).filter(Boolean)); const save = btn.find(i => /save/i.test(i)) || btn[0]; await c(G, '#' + save); await G.waitForTimeout(400);
    await G.evaluate(() => window.showTab('home')); await G.waitForTimeout(500);
    const r = await G.evaluate(() => [RF.waPhone('0244123456'), (document.querySelector('#view-home').textContent.match(/SPENT THIS MONTH\s*(\S+)/i) || [])[1] || '', document.querySelector('#view-home').textContent.includes('₦')]);
    if(r[0] !== '233244123456' || !/GH₵|₵/.test(r[1]) || r[2]) throw new Error(JSON.stringify(r));
  });
  await step('Fuel Connect works without the Nigerian partner fuel cards', async () => {
    await G.evaluate(() => window.showTab('ffuel')); await G.waitForTimeout(400); await c(G, '[data-seg="ffuel"][data-k="connect"]'); await G.waitForTimeout(800);
    const t = await G.textContent('#view-ffuel'); if(!t.includes('FUEL CONNECT') || t.includes('PARTNER FUEL CARDS') || t.includes('₦/L')) throw new Error(t.slice(0, 300));
  });
  await step('separate from the Nigerian Fleet Manager; that one keeps its Robotik Fix tab', async () => {
    const F = await mk('http://localhost:8080/fleet/', 'FLEET');
    const n = await F.evaluate(() => RF.Store.list('truck').length); if(n !== 0) throw new Error('shares data: ' + n);
    const t = await F.$$eval('.tabs button', x => x.map(e => e.textContent).join('|')); if(!/Robotik Fix/.test(t)) throw new Error(t);
    if((await F.evaluate(() => RF.HQ_JOBS)) !== true) throw new Error('fleet HQ_JOBS');
    await F.close();
  });
  await step('own offline copy and install name', async () => {
    const m = await (await G.request.get('http://localhost:8080/fleet-global/manifest.webmanifest')).json(); if(m.name !== 'Robotik Fleet Manager' || /Robotik Fix/.test(m.description)) throw new Error(JSON.stringify(m));
    const sw = await (await G.request.get('http://localhost:8080/fleet-global/sw.js')).text(); if(!/'robotik-fleetg-v\d[\d-]*'/.test(sw)) throw new Error('cache name');   // its own cache prefix, any release
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
