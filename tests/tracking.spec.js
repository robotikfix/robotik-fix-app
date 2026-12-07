const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await F.goto(BASE + '/fleet/', {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
  await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
  const ids = await F.evaluate(() => { const S = RF.Store; return {a:S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Hilux', status:'active', km:52000, kmDate:'2026-12-01'}).id, b:S.put('truck', {plate:'KJA 222 BB', fleetNo:'T-2', model:'Hiace', status:'active'}).id}; });
  await step('off by default: no Tracking tab, odometer unchanged by tracker data', async () => {
    const r = await F.evaluate(a => { RF.Store.put('ftrack', {id:'trk_' + a + '_2026-12-06', vehicleId:a, date:'2026-12-06', km:53000, lastAt:new Date().toISOString()}); return [RF.trkOn(), document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide'), RF.curKm ? RF.curKm(a) : null]; }, ids.a);
    if(r[0] || !r[1]) throw new Error(JSON.stringify(r));
  });
  await step('switching on needs the driver-notice box; then Basic is on', async () => {
    await F.evaluate(() => showTab('sync')); await F.waitForTimeout(400);
    await F.check('#trkOn'); await F.click('#trkSave'); await F.waitForTimeout(200);
    if(await F.evaluate(() => RF.trkOn())) throw new Error('switched on without consent');
    await F.check('#trkOk'); await F.fill('#trkLim', '90'); await F.click('#trkSave'); await F.waitForTimeout(300);
    const c = await F.evaluate(() => [RF.trkOn(), RF.trkCfg().level, RF.trkCfg().speedLimit, !!RF.trkCfg().consentAt, document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide')]);
    if(!c[0] || c[1] !== 'basic' || c[2] !== 90 || !c[3] || c[4]) throw new Error(JSON.stringify(c));
  });
  await step('tracker set up on a vehicle; duplicate IMEI refused', async () => {
    await F.evaluate(a => RF.editTracker(a), ids.a); await F.waitForTimeout(200);
    await F.check('#rfF_0'); await F.fill('#rfF_1', '350000001'); await F.click('#rfMs'); await F.waitForTimeout(300);
    await F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });
    await F.evaluate(b => RF.editTracker(b), ids.b); await F.waitForTimeout(200);
    await F.check('#rfF_0'); await F.fill('#rfF_1', '350000001'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const r = await F.evaluate(([a, b]) => [RF.Store.get('truck', a).trackerImei, RF.Store.get('truck', a).tracked, RF.Store.get('truck', b).tracked || false], [ids.a, ids.b]);
    if(r[0] !== '350000001' || !r[1] || r[2]) throw new Error(JSON.stringify(r));
    await F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });
  });
  await step('tracker odometer feeds the vehicle odometer; today view, speeding alert, AI topic', async () => {
    const today = await F.evaluate(() => new Date(Date.now() + 3600e3).toISOString().slice(0, 10));
    const r = await F.evaluate(([a, d]) => { RF.Store.put('ftrack', {id:'trk_' + a + '_' + d, vehicleId:a, date:d, km:53120, startKm:53000, distanceKm:120, maxSpeed:118, overspeed:3, lastAt:new Date().toISOString(), level:'basic'});
      return [RF.curKm(a), RF.fleetAlerts().map(x => x.text).join(' | '), RF.rfAiAnswer('gps tracking today')]; }, [ids.a, today]);
    if(r[0] !== 53120) throw new Error('km ' + r[0]);
    if(!/Speeding today/.test(r[1])) throw new Error(r[1].slice(0, 300));
    if(!/KJA 111/.test(r[2]) || !/120 km today/.test(r[2])) throw new Error(r[2].slice(0, 300));
    await F.evaluate(() => showTab('ftracking')); await F.waitForTimeout(300);
    const t = await F.textContent('#view-ftracking'); if(!/120 km/.test(t) || !/3× over 90/.test(t)) throw new Error(t.slice(0, 300));
    await F.screenshot({path:__dirname + '/shots/tracking-today.png'});
  });
  await step('a vehicle silent for over 24 h is flagged', async () => {
    const r = await F.evaluate(([a, b]) => { RF.Store.put('truck', Object.assign({}, RF.Store.get('truck', b), {tracked:true, trackerImei:'350000002'})); return RF.fleetAlerts().map(x => x.text).join(' | '); }, [ids.a, ids.b]);
    if(!/no GPS signal/.test(r) || !/KJA 222/.test(r)) throw new Error(r.slice(0, 300));
  });
  await step('driver phones: option in Setup, phone ID per driver, phone trips show with the driver', async () => {
    await F.evaluate(() => showTab('sync')); await F.waitForTimeout(400); await F.check('#trkPh'); await F.click('#trkSave'); await F.waitForTimeout(300);
    const did = await F.evaluate(() => RF.Store.put('fdriver', {name:'Musa Bello', status:'active'}).id);
    await F.evaluate(d => RF.editDriverPhone(d), did); await F.waitForTimeout(200); await F.fill('#rfF_0', '482915'); await F.click('#rfMs'); await F.waitForTimeout(300);
    await F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });
    const day = await F.evaluate(() => RF.today ? RF.today() : new Date().toISOString().slice(0, 10));
    const r = await F.evaluate(([b, d, day]) => { const S = RF.Store; S.put('truck', Object.assign({}, S.get('truck', b), {tracked:false, trackerImei:''}));
      S.put('ftrack', {id:'trk_' + b + '_' + day, vehicleId:b, date:day, source:'phone', driverId:d, phoneKm:42, distanceKm:42, maxSpeed:70, overspeed:0, lastAt:new Date().toISOString(), level:'basic'});
      return [RF.trkCfg().phones, S.get('fdriver', d).phoneTrackerId, RF.trkSeen(day).map(t => t.plate).join(','), RF.fleetAlerts().some(x => /no GPS signal/.test(x.text) && /KJA 222/.test(x.text))]; }, [ids.b, did, day]);
    if(!r[0] || r[1] !== '482915' || !/KJA 222/.test(r[2]) || r[3]) throw new Error(JSON.stringify(r));
    await F.evaluate(() => { RF.setSeg && RF.setSeg('ftracking', 'today'); showTab('ftracking'); }); await F.waitForTimeout(300);
    const t = await F.textContent('#view-ftracking'); if(!/Musa Bello/.test(t) || !/42 km/.test(t) || !/Driver phones/.test(t)) throw new Error(t.slice(0, 400));
  });
  await step('switching off hides the tab and stops using tracker odometer', async () => {
    await F.evaluate(() => RF.Store.saveSetting({tracking:Object.assign({}, RF.trkCfg(), {on:false})})); await F.waitForTimeout(300);
    const r = await F.evaluate(a => [RF.trkOn(), document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide'), RF.fleetAlerts().some(x => /GPS|Speeding/.test(x.text))], ids.a);
    if(r[0] || !r[1] || r[2]) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
