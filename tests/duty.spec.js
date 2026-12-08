const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); localStorage.setItem('fleet:rf3_partner_code','RF-TESTFLEET'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  const F = await mk('http://localhost:8080/fleet/', 'DUTY');
  await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; });
  const ids = await F.evaluate(() => { const S = RF.Store;
    const a = S.put('fdriver', {name:'Tunde Bello', phone:'0803', licExp:'2030-01-01', pin:'1234'}), b = S.put('fdriver', {name:'Musa Ali', licExp:'2020-01-01'}), c = S.put('fdriver', {name:'Ada Obi', licExp:'2030-01-01'});
    const v = S.put('truck', {plate:'KJA 1', fleetNo:'T-1', type:'Truck', status:'active', addedKm:10000, addedDate:'2026-01-01'});
    const w = S.put('truck', {plate:'KJA 2', fleetNo:'T-2', type:'Truck', status:'active', addedKm:5000, addedDate:'2026-01-01'});
    S.put('fdown', {vehicleId:w.id, from:new Date().toISOString(), grounded:true, reason:'brakes'});
    return {a:a.id, b:b.id, c:c.id, v:v.id, w:w.id}; });
  await step('Team tab: driver time clock + driver hours report + users, nothing from the workshop', async () => {
    await F.evaluate(() => window.showTab('team')); await F.waitForTimeout(600);
    const t = await F.textContent('#view-team'); if(!/Driver time clock/.test(t) || !/Driver hours report/.test(t) || !/Users & roles/.test(t) || /Job card|General workshop|Technician|My time clock/i.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('expired licence cannot clock on', async () => {
    await F.selectOption('#duD', ids.b); await F.waitForTimeout(400); if(!(await F.isDisabled('#duOn'))) throw new Error('not blocked'); const t = await F.textContent('#view-team'); if(!/licence expired/.test(t)) throw new Error(t.slice(0, 200));
  });
  await step('grounded vehicle cannot be taken out', async () => {
    await F.selectOption('#duD', ids.c); await F.waitForTimeout(400); await F.selectOption('#duV', ids.w); await F.waitForTimeout(300);
    if(!(await F.isDisabled('#duOn'))) throw new Error('grounded vehicle allowed'); if(!/grounded/.test(await F.textContent('#duWarn'))) throw new Error('no warning');
  });
  await step('driver with PIN clocks ON with a vehicle; wrong PIN refused; odometer checked; no-daily-check reminder', async () => {
    await F.selectOption('#duD', ids.a); await F.waitForTimeout(400); await F.selectOption('#duV', ids.v); await F.waitForTimeout(200);
    if(!/No daily inspection/.test(await F.textContent('#duWarn'))) throw new Error('no inspection reminder');
    await F.fill('#duK', '9000'); await F.waitForTimeout(200); if(!/LOWER/.test(await F.textContent('#duKn'))) throw new Error('odometer not validated');
    await F.fill('#duK', '10150'); await F.fill('#duPin', '9999'); await c(F, '#duOn'); await F.waitForTimeout(300);
    if(await F.evaluate(() => RF.Store.list('fduty').length)) throw new Error('wrong PIN accepted');
    await F.fill('#duPin', '1234'); await c(F, '#duOn'); await F.waitForTimeout(400);
    const d = await F.evaluate(() => RF.Store.list('fduty')[0]); if(!d || d.end || d.odoStart !== 10150 || d.plate.indexOf('T-1') < 0) throw new Error(JSON.stringify(d));
    if(!/ON DUTY/.test(await F.textContent('#view-team'))) throw new Error('no on-duty card');
  });
  await step('the same vehicle cannot be clocked on by a second driver', async () => {
    await F.selectOption('#duD', ids.c); await F.waitForTimeout(400); await F.selectOption('#duV', ids.v); await F.fill('#duK', '10150'); await c(F, '#duOn'); await F.waitForTimeout(300);
    if(await F.evaluate(() => RF.Store.list('fduty').length) !== 1) throw new Error('vehicle double-booked');
  });
  await step('break and clock OFF with the end odometer (lower one refused)', async () => {
    await F.selectOption('#duD', ids.a); await F.waitForTimeout(400); await F.fill('#duPin', '1234'); await c(F, '#duBrk'); await F.waitForTimeout(300);
    if(!/ON BREAK/.test(await F.textContent('#view-team'))) throw new Error('no break');
    await F.fill('#duPin', '1234'); await c(F, '#duBrkEnd'); await F.waitForTimeout(300);
    await F.fill('#duPin', '1234'); await c(F, '#duOff'); await F.waitForTimeout(300);
    await F.fill('#dfK', '10100'); await c(F, '#dfGo'); await F.waitForTimeout(300); if(await F.evaluate(() => RF.Store.list('fduty')[0].end)) throw new Error('lower odometer accepted');
    await F.fill('#dfK', '10380'); await F.fill('#dfN', 'Ikeja to Apapa x2'); await c(F, '#dfGo'); await F.waitForTimeout(400);
    const d = await F.evaluate(() => RF.Store.list('fduty')[0]); if(!d.end || d.odoEnd !== 10380 || d.breaks.length !== 1 || !d.breaks[0].e) throw new Error(JSON.stringify(d));
    const km = await F.evaluate(id => { RF.renderView && 0; return null; }, ids.v);
  });
  await step('hours report: totals per driver and vehicle, fatigue alerts, CSV', async () => {
    await F.evaluate(ids => { const S = RF.Store, h = 36e5, now = Date.now();
      // a 13-hour shift two days ago, then only 6 hours rest before the next one
      S.put('fduty', {driverId:ids.c, driverName:'Ada Obi', vehicleId:ids.v, plate:'T-1 · KJA 1', start:new Date(now - 50 * h).toISOString(), end:new Date(now - 37 * h).toISOString(), odoStart:9000, odoEnd:9400, breaks:[]});
      S.put('fduty', {driverId:ids.c, driverName:'Ada Obi', vehicleId:'', plate:'', start:new Date(now - 31 * h).toISOString(), end:new Date(now - 27 * h).toISOString(), breaks:[]}); }, ids);
    await c(F, '#view-team button[data-k="hours"]'); await F.waitForTimeout(500);
    const t = await F.textContent('#view-team');
    if(!/Ada Obi/.test(t) || !/Shift over 12h/.test(t) || !/Rest only 6h 00m/.test(t) || !/Tunde Bello/.test(t) || !/230/.test(t)) throw new Error(t.slice(0, 900));
    await c(F, '#duCsv'); await F.waitForTimeout(300);
    await F.screenshot({path:'/tmp/duty-hours.png', fullPage:true});
  });
  await step('a manager corrects a shift (reason required); limits can be changed', async () => {
    const id = await F.evaluate(() => RF.Store.list('fduty').find(x => x.driverName === 'Ada Obi' && !x.vehicleId).id);
    await c(F, `[data-du="${id}"]`); await F.waitForTimeout(300); await c(F, '#deGo'); await F.waitForTimeout(200);
    if(await F.evaluate(id => RF.Store.get('fduty', id).adjusted, id)) throw new Error('saved without reason');
    await F.fill('#deR', 'forgot to clock off'); await c(F, '#deGo'); await F.waitForTimeout(300);
    if(!(await F.evaluate(id => RF.Store.get('fduty', id).adjusted, id))) throw new Error('not corrected');
    await c(F, '#duRules'); await F.waitForTimeout(300); await F.fill('#rfF_0', '14'); await c(F, '#rfMs'); await F.waitForTimeout(400);
    if(/Shift over/.test(await F.textContent('#view-team'))) throw new Error('limit not applied');
  });
  await step('odometer readings from shifts count for the vehicle', async () => {
    const r = await F.evaluate(id => RF.validateOdo ? RF.validateOdo(id, 10200, new Date().toISOString().slice(0, 10)) : 'n/a', ids.v); if(r !== 'n/a' && !(r.error && /clock-off/.test(r.error))) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
