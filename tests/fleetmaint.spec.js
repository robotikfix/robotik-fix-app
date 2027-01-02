require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  const errors = []; let fails = 0;
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ fails++; errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message)); F.on('dialog', d => d.accept());
  const c = async s => { await F.click(s); await F.waitForTimeout(200); };
  await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1200);
  await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; window.prompt = () => 'test: separate purchase'; RF.Store.saveSetting({pmAuto:{on:false}}); RF.Store.saveSetting({brand:{short:'Demo Fleet', companies:[{name:'Demo Fleet', address:'Lagos'}]}}); });

  const doCheck = async (P, vid, driverName, fails, km) => { await P.evaluate(v => RF.dailyCheck(v), vid); await P.waitForTimeout(200);
    await P.selectOption('#dcD', {label:driverName}); await P.fill('#dcK', String(km));
    const rows = await P.$$eval('[data-dci]', r => r.map(x => x.dataset.dci));
    for(const r of rows){ if(fails[r]){ await P.click(`[data-dci="${r}"] [data-dcv="Fail"]`); await P.fill(`[data-dcn="${r}"]`, fails[r]); } else await P.click(`[data-dci="${r}"] [data-dcv="Pass"]`); }
    await P.click('#dcSave'); await P.waitForTimeout(300); };
  const D = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const field = async (label) => F.$$eval('#rfModal label', (ls, label) => { const l = ls.find(x => x.textContent.trim().startsWith(label)); return l ? (l.htmlFor || (l.querySelector('input') || {}).id || null) : null; }, label);
  const addVeh = async (o) => { await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(200); await c('#fvAdd');
    for(const [k, v] of Object.entries(o)){ const id = await field(k); if(!id) throw new Error('no field ' + k); const tag = await F.$eval('#' + id, e => e.tagName); if(tag === 'SELECT') await F.selectOption('#' + id, {label:v}); else await F.fill('#' + id, String(v)); }
    const cfg = await F.$eval('#' + await field('Wheel layout'), e => e.value); await c('#rfModal button:text-is("Save")'); return cfg; };
  await step('wheel layout is chosen from the vehicle type', async () => {
    const a = await addVeh({'Registration no.':'RF 023', 'Fleet / unit no.':'RF-023', 'Make & model':'Toyota Hilux 2.4', 'Type':'Pickup', 'Odometer now':'60000'});
    const b = await addVeh({'Registration no.':'RF 015', 'Fleet / unit no.':'RF-015', 'Make & model':'Toyota Prado', 'Type':'SUV / 4x4', 'Engine':'Petrol', 'Odometer now':'81200'});
    const d = await addVeh({'Registration no.':'RF 031', 'Fleet / unit no.':'RF-031', 'Make & model':'Sinotruk Howo', 'Type':'Tipper 8x4', 'Odometer now':'40000'});
    const e = await addVeh({'Registration no.':'RF 040', 'Fleet / unit no.':'RF-040', 'Make & model':'Toyota Hiace', 'Type':'Van / bus', 'Odometer now':'10000'});
    const g = await addVeh({'Registration no.':'RF 008', 'Fleet / unit no.':'RF-008', 'Make & model':'Toyota Camry', 'Type':'Car', 'Engine':'Petrol', 'Odometer now':'50000'});
    if([a, b, d, e, g].join() !== '4,4,12,6,4') throw new Error([a, b, d, e, g]);
  });
  const id = async fno => F.evaluate(f => RF.Store.list('truck').find(t => t.fleetNo === f).id, fno);
  const H = await id('RF-023'), P = await id('RF-015'), T = await id('RF-031'), C = await id('RF-008');
  await step('maintenance plan matched by type and engine; not confirmed until checked', async () => {
    const r = await F.evaluate(([H, P, T]) => [H, P, T].map(i => RF.planFor(RF.Store.get('truck', i)).id), [H, P, T]);
    if(r.join() !== 'fp_light_diesel,fp_light_petrol,fp_heavy_diesel') throw new Error(r);
    const al = await F.evaluate(() => RF.fleetAlerts().filter(a => /not yet confirmed/.test(a.text)).length); if(al !== 3) throw new Error('unconfirmed alerts ' + al);
  });
  await step('a make/model plan wins; confirmation needs a source; changing an interval removes it', async () => {
    await F.evaluate(() => { RF.segSet = 1; }); await F.evaluate(() => { window.showTab('fservice'); }); await F.waitForTimeout(200); await c('[data-seg=fservice][data-k=plans]');
    await c('#fpNew'); await F.fill('#fpN', 'Toyota Hilux 2.4 diesel'); await F.fill('#fpM', 'Toyota Hilux'); await F.selectOption('#fpE', 'Diesel');
    await F.fill('[data-pk="0"][data-pf="km"]', '5000'); await F.fill('[data-pk="0"][data-pf="months"]', '6');
    await c('#fpConf'); if(!(await F.isVisible('#fpN'))) throw new Error('confirmed without source');
    await F.fill('#fpSrc', 'Owner manual p.312'); await c('#fpConf'); await F.fill('#ptIn', 'Femi Ojo'); await c('#ptOk'); await F.waitForTimeout(300);
    const p = await F.evaluate(H => RF.planFor(RF.Store.get('truck', H)), H); if(p.name !== 'Toyota Hilux 2.4 diesel' || !p.confirmed || p.confirmedBy !== 'Femi Ojo' || p.items[0].km !== 5000) throw new Error(JSON.stringify(p).slice(0, 300));
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
    await F.evaluate(() => window.showTab('fservice')); await F.waitForTimeout(200); await F.click('[data-fpe]:has-text("Toyota Hilux 2.4 diesel")'); await F.waitForTimeout(200);
    await F.fill('[data-pk="0"][data-pf="km"]', '7000'); await c('#fpSave'); const p2 = await F.evaluate(H => RF.planFor(RF.Store.get('truck', H)), H); if(p2.confirmed || p2.items[0].km !== 7000) throw new Error('confirmation kept after change');
    await F.evaluate(H => { const p = RF.planFor(RF.Store.get('truck', H)); RF.Store.put('fplan', Object.assign({}, p, {items:p.items.map((i, k) => k ? i : Object.assign({}, i, {km:5000})), confirmed:true, confirmedBy:'Femi Ojo', source:'Owner manual p.312'})); }, H);
  });
  await step('each item has its own last done / next due; marking done resets only that item', async () => {
    await F.evaluate(([P, D]) => { RF.Store.put('fservice', {vehicleId:P, date:D, km:70000, type:'Routine service', items:['oil'], baseline:true, cost:0}); RF.Store.put('fservice', {vehicleId:P, date:D, km:78000, type:'Routine service', items:['rot'], cost:0}); }, [P, D(100)]);
    const ms = await F.evaluate(P => RF.maintStatus(RF.Store.get('truck', P)).items.map(i => [i.key, i.dueKm, i.state]), P);
    const oil = ms.find(x => x[0] === 'oil'), rot = ms.find(x => x[0] === 'rot');
    if(oil[1] !== 80000 || oil[2] !== 'overdue' || rot[1] !== 88000 || rot[2] !== 'ok') throw new Error(JSON.stringify(ms));
    // log a service with the oil item ticked through the form
    await F.evaluate(P => RF.editService(null, {vehicleId:P}), P); await F.waitForTimeout(200);
    await F.check('#fsItems [data-mi="oil"]'); await F.fill('#rfF_2', '81300'); await c('#rfModal button:text-is("Save")');
    const ms2 = await F.evaluate(P => RF.maintStatus(RF.Store.get('truck', P)).items.find(i => i.key === 'oil'), P); if(ms2.dueKm !== 91300 || ms2.state !== 'ok' || ms2.hist.length !== 2) throw new Error(JSON.stringify([ms2.dueKm, ms2.state, ms2.hist.length]));
    const rot2 = await F.evaluate(P => RF.maintStatus(RF.Store.get('truck', P)).items.find(i => i.key === 'rot').dueKm, P); if(rot2 !== 88000) throw new Error('rotation changed ' + rot2);
  });
  await step('severe duty shortens intervals; overdue by km shown for management', async () => {
    await F.evaluate(([P, T]) => { const t = RF.Store.get('truck', P); RF.Store.put('fservice', {vehicleId:P, date:new Date().toISOString().slice(0, 10), km:70000, type:'Routine service', items:['airf'], baseline:true});
      const tr = RF.Store.get('truck', T); RF.Store.put('truck', Object.assign({}, tr, {duty:'Severe'})); RF.Store.put('fservice', {vehicleId:T, date:new Date().toISOString().slice(0, 10), km:32000, type:'Routine service', items:['oil'], baseline:true}); }, [P, T]);
    const t = await F.evaluate(T => RF.maintStatus(RF.Store.get('truck', T)).items.find(i => i.key === 'oil'), T);
    if(t.ivKm !== 7500 || t.dueKm !== 39500 || t.state !== 'overdue') throw new Error(JSON.stringify([t.ivKm, t.dueKm, t.state]));   // 15000 × 0.5; 40000 now → wait, overdue? 41300-40000 = 1300 left
  });
  await step('downtime from real times; overlapping repairs counted once', async () => {
    await F.evaluate(C => { const iso = (d, h) => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(h, 0, 0, 0); return x.toISOString(); };
      RF.Store.put('fdown', {vehicleId:C, from:iso(6, 8), to:iso(4, 8), cat:'Repair', serviceId:'a'}); RF.Store.put('fdown', {vehicleId:C, from:iso(5, 8), to:iso(3, 8), cat:'Repair', serviceId:'b'}); }, C);
    const h = await F.evaluate(C => RF.downHours(C, new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), new Date().toISOString().slice(0, 10)), C);
    if(Math.abs(h - 72) > 0.01) throw new Error('hours ' + h);
    const s = await F.evaluate(() => RF.fleetStats(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), new Date().toISOString().slice(0, 10)));   // last 30 days (early in a month the repairs fall in last month) if(s.avail == null || s.avail >= 1) throw new Error('availability ' + s.avail);
  });
  await step('take off road and back in service with date & time', async () => {
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(200); if(!(await F.$('[data-foff="' + C + '"], [data-fback="' + C + '"]'))){ await F.click('[data-fo="' + C + '"]'); await F.waitForTimeout(300); }
    await c('[data-foff="' + C + '"]'); await F.selectOption('#' + await field('Why'), 'Accident'); await c('#rfModal button:text-is("Save")');
    let st = await F.evaluate(C => [RF.Store.get('truck', C).status, RF.Store.list('fdown').filter(d => d.vehicleId === C && !d.to).length], C); if(st[0] !== 'workshop' || st[1] !== 1) throw new Error(st);
    await c('[data-fback="' + C + '"]'); await c('#rfModal button:text-is("Save")');
    st = await F.evaluate(C => [RF.Store.get('truck', C).status, RF.Store.list('fdown').filter(d => d.vehicleId === C && !d.to).length], C); if(st[0] !== 'active' || st[1] !== 0) throw new Error(st);
  });
  await step('a brake defect grounds the vehicle; it cannot go back into service', async () => {
    await F.evaluate(() => RF.Store.put('fdriver', {name:'Ada Driver', status:'active'})); await doCheck(F, H, 'Ada Driver', {Brakes:'Pedal goes to the floor'}, 60100);
    const g = await F.evaluate(H => [RF.isGrounded(H), RF.Store.get('truck', H).status], H); if(!g[0] || g[1] !== 'offroad') throw new Error(g);
    const err = await F.evaluate(H => { try{ RF.returnToService(H); return 'no error'; }catch(e){ return e.message; } }, H); if(!/grounded/i.test(err)) throw new Error(err);
    await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(300); const t = await F.textContent('.fl-urgent');
    for(const x of ['RF-023 — Toyota Hilux 2.4', 'Brakes defect — vehicle grounded', 'RF-031', 'Preventive maintenance overdue by']) if(!t.includes(x)) throw new Error('urgent card missing ' + x + ': ' + t.slice(0, 400));
    await F.screenshot({path:'/tmp/fm-home.png', fullPage:true});
  });
  await step('clearing a safety defect needs repair, passed re-inspection and authorised confirmation', async () => {
    await F.evaluate(() => window.showTab('fchecks')); await F.waitForTimeout(300); await c('[data-fcfix]');
    await c('#cdSave'); if(!(await F.isVisible('#cdSave'))) throw new Error('saved without repair');
    await F.fill('#cdD', 'Replaced master cylinder, bled brakes'); await F.fill('#cdBy', 'Robotik Fix'); await F.fill('#cdA', 'Femi Ojo'); await F.selectOption('#cdI', 'fail'); await c('#cdSave');
    let r = await F.evaluate(H => [RF.isGrounded(H), RF.Store.list('fservice').filter(s => s.vehicleId === H && /master cylinder/.test(s.desc || '')).length], H); if(!r[0] || r[1] !== 1) throw new Error('fail result ' + r);
    await c('[data-fcfix]'); await F.selectOption('#cdI', 'pass'); await F.fill('#cdA', 'Femi Ojo'); await c('#cdSave');
    if(!(await F.isVisible('#cdSave'))) throw new Error('released without authorised confirmation');
    await F.check('#cdOk'); await c('#cdSave');
    r = await F.evaluate(H => { const c = RF.Store.list('fcheck').find(x => x.vehicleId === H); return [RF.isGrounded(H), RF.Store.get('truck', H).status, c.fixed, c.clearedBy, !!c.repairId, c.inspections.length, RF.Store.list('fdown').filter(d => d.vehicleId === H && !d.to).length]; }, H);
    if(JSON.stringify(r) !== JSON.stringify([false, 'active', true, 'Femi Ojo', true, 2, 0])) throw new Error(JSON.stringify(r));
  });
  await step('fuel consumption above the vehicle\'s own average is flagged', async () => {
    await F.evaluate(C => { const P = RF.Store.put.bind(RF.Store), d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      [[25, 50000, 40], [20, 50480, 40], [15, 50960, 40], [10, 51440, 40], [5, 51920, 40], [1, 52280, 40]].forEach(([n, km, l]) => P('ffuel', {vehicleId:C, date:d(n), km, litres:l, cost:l * 1000, full:true})); }, C);
    const a = await F.evaluate(C => RF.fuelAnomaly(C), C); if(!a || Math.round(a.pct) !== 33) throw new Error(JSON.stringify(a));
    await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(300); const t = await F.textContent('.fl-urgent'); if(!t.includes('RF-008') || !t.includes('Fuel consumption 33% above')) throw new Error(t.slice(0, 500));
  });
  await step('vehicle card shows the schedule with last done / next due per item', async () => {
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(200); if(!(await F.$('[data-fmv="' + P + '"]'))){ await F.click('[data-fo="' + P + '"]'); await F.waitForTimeout(300); }
    const t = await F.textContent('.fl-sched'); if(!t.includes('Engine oil & oil filter') || !t.includes('91,300 km') || !t.includes('intervals not confirmed')) throw new Error(t.slice(0, 300));
    await F.click('[data-fmi="oil"][data-fmv="' + P + '"]'); await F.waitForTimeout(200); const m = await F.textContent('#rfModal'); if(!m.includes('Completion history') || !m.includes('81,300 km')) throw new Error(m.slice(0, 300));
    await F.screenshot({path:'/tmp/fm-veh.png', fullPage:true});
  });
  await step('reports show availability and downtime hours', async () => {
    await F.evaluate(() => { document.getElementById('rfModal').classList.remove('on'); window.showTab('freports'); }); await F.waitForTimeout(300);
    const t = await F.textContent('#frBody'); if(!t.includes('Availability') || !t.includes('Hours off road per vehicle')) throw new Error(t.slice(0, 300));
  });

  await step('corporate dashboard tiles and budget', async () => {
    await F.evaluate(() => RF.Store.saveSetting({fleetBudget:{monthly:9000000, Fuel:4500000}})); await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(300);
    const tiles = await F.$$eval('.fl-k .l', l => l.map(x => x.textContent).join('|'));
    if(tiles !== 'Total vehicles|Available|Under repair|Grounded|Availability|PM compliance|Service overdue|Checks completed|Documents expiring') throw new Error(tiles);
    const k = await F.evaluate(() => { const k = RF.dashKpis(); return [k.total, k.available + k.repair + k.grounded, k.overdueV]; }); if(k[0] !== 5 || k[1] !== 5) throw new Error(k);
    const b = await F.textContent('.fl-budget'); if(!/remaining in monthly budget|over the monthly budget/.test(b) || !b.includes('9,000,000')) throw new Error(b.slice(0, 300));
    if(!(await F.$('.fl-budget svg'))) throw new Error('no category chart');
    await F.screenshot({path:'/tmp/f7-home.png', fullPage:true});
  });
  await step('health assessment: score, DTC check, safety failure overrides and grounds, signed report', async () => {
    await F.evaluate(() => window.showTab('fhealth')); await F.waitForTimeout(200); await F.click('[data-fhn="' + C + '"]'); await F.waitForTimeout(200);
    for(const [k, v] of [['engine', '85'], ['brakes', '100'], ['ac', '70'], ['tyres', '85'], ['body', '70']]) await F.selectOption(`[data-hs="${k}"]`, v);
    const res = await F.textContent('#haRes'); if(!/Overall condition: \d+%/.test(res)) throw new Error(res);
    await F.fill('#haA', 'Tunde (Robotik Fix)'); await F.selectOption('#haO', 'Robotik Fix'); await F.fill('#haDtc', 'P0420, XYZ'); await F.click('#haSave'); await F.waitForTimeout(200);
    if(!(await F.isVisible('#haSave'))) throw new Error('bad DTC accepted');
    await F.fill('#haDtc', 'P0420'); await F.fill('[data-hr="0"][data-f="desc"]', 'Replace catalytic converter'); await F.fill('[data-hr="0"][data-f="cost"]', '350000');
    const box = await F.$eval('#haSig', e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }); await F.mouse.move(box[0] + 20, box[1] + 40); await F.mouse.down(); await F.mouse.move(box[0] + 120, box[1] + 70, {steps:5}); await F.mouse.up();
    await F.click('#haSave'); await F.waitForTimeout(200); if(!(await F.isVisible('#haSave'))) throw new Error('saved without sign-off tick');
    await F.check('#haSigOk'); await F.click('#haSave'); await F.waitForTimeout(400);
    const h = await F.evaluate(C => { const h = RF.latestHealth(C); return [h.score, h.unsafe, !!h.signature, h.dtcs.join(), h.no, RF.isGrounded(C)]; }, C);
    if(h[1] !== false || !h[2] || h[3] !== 'P0420' || !/^VHA-\d{4}-001$/.test(h[4]) || h[5]) throw new Error(JSON.stringify(h));
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
    await F.click('[data-fhn="' + P + '"]'); await F.waitForTimeout(200);
    for(const [k, v] of [['engine', '100'], ['trans', '100'], ['brakes', '0'], ['ac', '100']]) await F.selectOption(`[data-hs="${k}"]`, v);
    const r2 = await F.textContent('#haRes'); if(!r2.includes('UNSAFE') || !r2.includes('Brakes') || !r2.includes('overridden')) throw new Error(r2);
    await F.fill('#haA', 'In-house tech'); await F.click('#haSave'); await F.waitForTimeout(400);
    const g = await F.evaluate(P => [RF.isGrounded(P), RF.latestHealth(P).unsafe, RF.healthResult(RF.latestHealth(P)).score], P); if(!g[0] || !g[1] || g[2] !== 67) throw new Error('not grounded/overridden ' + g);
    const rep = await F.evaluate(C => RF.healthReportHtml(RF.latestHealth(C)), C); if(!rep.includes('VEHICLE HEALTH REPORT') || !rep.includes('P0420') || !rep.includes('350,000') || !rep.includes('<img')) throw new Error('report');
    const rep2 = await F.evaluate(P => RF.healthReportHtml(RF.latestHealth(P)), P); if(!rep2.includes('NOT SAFE TO DRIVE')) throw new Error('unsafe report');
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  });
  await step('incident: downtime, close needs investigation, stays on vehicle and driver', async () => {
    await F.evaluate(() => { RF.Store.put('fdriver', {name:'Musa Bello', status:'active'}); window.showTab('fincidents'); }); await F.waitForTimeout(200); await F.click('#fiNew'); await F.waitForTimeout(200);
    const did = await F.evaluate(() => RF.Store.list('fdriver').find(d => d.name === 'Musa Bello').id);
    await F.selectOption('#inV', C); await F.selectOption('#inD', did); await F.fill('#inDesc', 'Rear-ended at Ikate junction by a bus'); await F.fill('#inL', 'Ikate'); await F.fill('#in3N', 'BRT Bus 12'); await F.selectOption('#inCS', 'Claim filed'); await F.fill('#inCR', 'AXA-55821');
    await F.fill('#inE', '480000'); const iso = (d, h) => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(h, 0, 0, 0); return new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
    await F.fill('#inOF', iso(2, 9)); await F.click('#inSave'); await F.waitForTimeout(300);
    let r = await F.evaluate(C => [RF.Store.list('fincident').length, RF.Store.get('truck', C).status, RF.Store.list('fdown').filter(d => d.incidentId && !d.to).length], C); if(r.join() !== '1,offroad,1') throw new Error(r);
    await F.click('[data-fio]'); await F.waitForTimeout(200); await F.click('#inClose'); await F.waitForTimeout(200); if(!(await F.isVisible('#inClose'))) throw new Error('closed without investigation');
    await F.fill('#inCause', 'Bus braked late'); await F.fill('#inAct', 'Defensive driving refresher'); await F.click('#inClose'); await F.waitForTimeout(200); if(!(await F.isVisible('#inClose'))) throw new Error('closed while still off road');
    await F.fill('#inOT', iso(1, 9)); await F.click('#inClose'); await F.waitForTimeout(400);
    r = await F.evaluate(C => { const i = RF.Store.list('fincident')[0]; return [i.status, i.no, RF.Store.get('truck', C).status, RF.downHours(C, new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), new Date().toISOString().slice(0, 10))]; }, C);
    if(r[0] !== 'closed' || !/^INC-\d{4}-001$/.test(r[1]) || r[2] !== 'active' || r[3] < 23.9) throw new Error(JSON.stringify(r));
    await F.evaluate(() => window.showTab('fdrivers')); await F.waitForTimeout(200); if(!(await F.textContent('#view-fdrivers')).includes('Incidents: 1')) throw new Error('not on driver');
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(200); if(!(await F.$('[data-fiv]'))) { await F.click('[data-fo="' + C + '"]'); await F.waitForTimeout(200); }
    if(!(await F.textContent('#view-fvehicles')).includes('INC-')) throw new Error('not on vehicle');
    const rep = await F.evaluate(() => RF.incidentReportHtml(RF.Store.list('fincident')[0])); if(!rep.includes('AXA-55821') || !rep.includes('Defensive driving') || !rep.includes('Musa Bello')) throw new Error('report');
  });
  await step('health assessment can be booked with Robotik Fix', async () => {
    await F.evaluate(() => window.showTab('fhealth')); await F.waitForTimeout(200); await F.click('#fhRob'); await F.waitForTimeout(300);
    if(await F.$eval('#rsSvc', s => s.value) !== 'health') throw new Error('not preselected');
  });

  const ap = async (lvl) => { await F.selectOption('#apL', {index:lvl}); await F.fill('#apN', 'Ada Obi'); await F.check('#apOk'); await F.click('#apGo'); await F.waitForTimeout(300); };
  const save = async () => { await F.click('#rfModal button:text-is("Save")'); await F.waitForTimeout(300); };
  const fillL = async (label, val) => { const id = await field(label); if(!id) throw new Error('no field ' + label); const tag = await F.$eval('#' + id, e => e.tagName + (e.type ? ':' + e.type : '')); if(tag.startsWith('SELECT')) await F.selectOption('#' + id, val); else if(tag.endsWith('checkbox')) await F.check('#' + id); else await F.fill('#' + id, String(val)); };
  await step('maintenance request: 8 stages, approval limits, QC by someone else, invoice over approval needs re-approval', async () => {
    await F.evaluate(() => { RF.setSeg('fservice', 'requests'); window.showTab('fservice'); }); await F.waitForTimeout(200); await F.click('#rqNew'); await F.waitForTimeout(200);
    await F.selectOption('#rfF_0', C); await fillL('What is wrong', 'Gearbox slipping in 3rd'); await save();
    const act = async () => { await F.click('[data-rqa]'); await F.waitForTimeout(250); };
    await act(); await save();                                            // reviewed
    await act(); await fillL('Diagnosis', 'Worn clutch pack'); await fillL('Diagnosed by', 'Musa'); await save();
    await act(); await fillL('Estimated cost', '300000'); await fillL('Estimate from', 'In-house'); await save();
    await act(); await ap(1); if(!(await F.isVisible('#apGo'))) throw new Error('fleet manager (250k) approved 300k');
    await ap(2); let r = await F.evaluate(() => RF.Store.list('freq')[0]); if(r.stage !== 'approved' || r.approval.level !== 'Operations manager') throw new Error(JSON.stringify(r).slice(0, 200));
    await act(); await fillL('Work done', 'Replaced clutch pack'); await fillL('Repaired by', 'Musa'); await save();
    await act(); await fillL('Inspection notes', 'Road test OK'); await fillL('Inspected by', 'Musa'); await save(); if(!(await F.isVisible('#rfModal.on'))) throw new Error('repairer did own QC');
    await fillL('Inspected by', 'Femi'); await save();
    await act(); await fillL('Invoice no.', 'INV-77'); await fillL('Invoice amount', '340000'); await save(); await F.waitForTimeout(300);
    if(!(await F.isVisible('#apGo'))) throw new Error('invoice 13% over approval was not sent for approval'); await ap(3); await F.waitForTimeout(400);
    r = await F.evaluate(() => { const r = RF.Store.list('freq')[0]; return [r.stage, r.invoice, r.variance, (r.extraApproval || {}).level, (RF.Store.get('fservice', r.serviceId) || {}).cost, r.history.length]; });
    if(JSON.stringify(r) !== JSON.stringify(['released', 340000, 40000, 'Managing director', 340000, 8])) throw new Error(JSON.stringify(r));
  });
  await step('budgets with 80 / 90 / 100 % alerts for fleet, department and vehicle', async () => {
    await F.evaluate(C => { const t = RF.Store.get('truck', C); RF.Store.put('truck', Object.assign({}, t, {dept:'Sales', budgetMonthly:100000})); }, C);
    const spent = await F.evaluate(() => { const p = RF.periodOf('month'); return RF.costEntries(p.f, p.t).reduce((a, c) => a + c.amount, 0); });
    await F.evaluate(sp => RF.Store.saveSetting({fleetBudget:{monthly:Math.round(sp / 0.85)}, fleetDeptBudgets:{Sales:{monthly:Math.round(sp / 0.95)}}}), spent);
    const L = await F.evaluate(() => RF.budgetLines().map(l => [l.scope, l.period, Math.round(l.pct * 100)]));
    const fleet = L.find(x => x[0] === 'Fleet'), veh = L.find(x => x[0] === 'Vehicle'); if(!fleet || fleet[2] !== 85 || !veh || veh[2] < 100) throw new Error(JSON.stringify(L));
    const al = await F.evaluate(() => RF.fleetAlerts().filter(a => a.icon === '💰').map(a => a.sev)); if(!al.includes(3) || !al.includes(2)) throw new Error('budget alerts ' + al);
    await F.evaluate(() => { window.showTab('freports'); }); await F.waitForTimeout(200); await F.click('[data-seg=freports][data-k=budgets]'); await F.waitForTimeout(300);
    const t = await F.textContent('#view-freports'); if(!t.includes('FLEET BUDGET CONTROLLER') || !t.includes('85.0% of approved budget utilised')) throw new Error(t.slice(0, 400));
  });
  await step('fuel exceptions: duplicate receipt, over tank, odometer backwards, frequent refuelling, deterioration vs benchmark', async () => {
    const T2 = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'RF-040').id);
    await F.evaluate(T2 => { const t = RF.Store.get('truck', T2); RF.Store.put('truck', Object.assign({}, t, {tankL:70, benchKmpl:10})); const P = RF.Store.put.bind(RF.Store), d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      P('ffuel', {vehicleId:T2, date:d(9), km:10000, litres:60, cost:60000, full:true, receiptNo:'R-1'}); P('ffuel', {vehicleId:T2, date:d(6), km:10420, litres:60, cost:60000, full:true, receiptNo:'R-2'});
      P('ffuel', {vehicleId:T2, date:d(3), km:10300, litres:85, cost:85000, full:true, receiptNo:'R-2'}); P('ffuel', {vehicleId:T2, date:d(3), time:'18:00', km:10330, litres:40, cost:40000, full:true}); }, T2);
    const kinds = await F.evaluate(T2 => [...new Set(RF.fuelExceptions().filter(e => e.vehicleId === T2).map(e => e.kind))].sort(), T2);
    for(const k of ['Duplicate receipt', 'Exceeds tank capacity', 'Odometer went backwards', 'Frequent refuelling', 'Fuel efficiency deterioration']) if(!kinds.includes(k)) throw new Error('missing ' + k + ': ' + kinds);
    const det = await F.evaluate(T2 => RF.fuelExceptions().find(e => e.vehicleId === T2 && e.kind === 'Fuel efficiency deterioration').text, T2); if(!/below expected .*benchmark/.test(det)) throw new Error(det);
    await F.evaluate(() => { RF.setSeg('ffuel', 'exceptions'); window.showTab('ffuel'); }); await F.waitForTimeout(300); if(!(await F.textContent('#view-ffuel')).includes('FUEL EXCEPTION REPORT')) throw new Error('no exceptions screen');
  });
  await step('tyre register: unique ID, DOT age, wear rate, cost per km, premature failure, retread', async () => {
    const W = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'RF-031').id);
    await F.evaluate(W => { const t = RF.Store.get('truck', W); RF.Store.put('truck', Object.assign({}, t, {km:40000})); RF.tyreAction(RF.Store.get('truck', W), 'S1-L'); }, W); await F.waitForTimeout(200);
    await fillL('Serial no.', 'MX123'); await fillL('DOT date code', '1418'); await fillL('Brand & pattern', 'Michelin X Multi'); await fillL('Size (new', '315/80R22.5'); await fillL('Purchase cost', '420000'); await fillL('Tread when new', '18'); await save();
    let ty = await F.evaluate(() => RF.Store.list('ftyre')[0]); if(ty.tid !== 'TY-0001' || ty.status !== 'fitted' || ty.pos !== 'S1-L') throw new Error(JSON.stringify(ty));
    await F.evaluate(W => { const t = RF.Store.get('truck', W); RF.Store.put('truck', Object.assign({}, t, {km:50000})); RF.tyreAction(RF.Store.get('truck', W), 'S1-L'); }, W); await F.waitForTimeout(200);
    await fillL('Action', 'inspect'); await fillL('Odometer', '50000'); await fillL('Tread depth', '14'); await fillL('Pressure', '90'); await save();
    const L = await F.evaluate(() => { const ty = RF.Store.list('ftyre')[0]; const l = RF.tyreLife(ty); return [l.km, l.wear, Math.round(l.cpk)]; }); if(L[0] !== 10000 || Math.abs(L[1] - 0.4) > 0.001 || L[2] !== 42) throw new Error(JSON.stringify(L));
    const al = await F.evaluate(() => RF.fleetAlerts().filter(a => a.icon === '🛞').map(a => a.text).join(' | ')); if(!/years old/.test(al) || !/pressure 90 psi/.test(al)) throw new Error(al);
    await F.evaluate(W => RF.tyreAction(RF.Store.get('truck', W), 'S1-L'), W); await F.waitForTimeout(200);
    await fillL('Action', 'remove'); await fillL('Odometer', '50000'); await fillL('Removal reason', 'Burst / blowout'); await fillL('After removal', 'retread'); await save();
    ty = await F.evaluate(() => RF.Store.list('ftyre')[0]); if(ty.status !== 'retread' || ty.removals.length !== 1 || ty.removals[0].kmRun !== 10000) throw new Error(JSON.stringify(ty).slice(0, 300));
    await F.evaluate(() => { RF.setSeg('fleet', 'analysis'); window.showTab('fleet'); }); await F.waitForTimeout(300); const t = await F.textContent('#view-fleet'); if(!t.includes('Premature failures') || !t.includes('Burst / blowout')) throw new Error(t.slice(0, 300));
    await F.evaluate(() => { RF.setSeg('fleet', 'stock'); window.showTab('fleet'); }); await F.waitForTimeout(300); await F.click('[data-tyo]'); await F.click('#tdBack'); await F.waitForTimeout(200);
    await fillL('Retread cost', '120000'); await fillL('New tread depth', '15'); await fillL('Passed the retreader', true); await save();
    ty = await F.evaluate(() => RF.Store.list('ftyre')[0]); if(ty.status !== 'stock' || ty.retreads.length !== 1 || ty.pendingCost !== 120000) throw new Error(JSON.stringify(ty).slice(0, 300));
  });
  await step('driver score: transparent components, vehicle-adjusted fuel, only preventable incidents count', async () => {
    const d = await F.evaluate(() => RF.Store.list('fdriver').find(x => x.name === 'Musa Bello').id);
    const s0 = await F.evaluate(d => RF.driverScore(d), d); const saf0 = s0.comp.find(c => c[0] === 'Safety performance')[1];
    await F.evaluate(d => { const i = RF.Store.list('fincident')[0]; RF.Store.put('fincident', Object.assign({}, i, {preventable:'No'})); }, d);
    const s1 = await F.evaluate(d => RF.driverScore(d), d); if(s1.comp.find(c => c[0] === 'Safety performance')[1] !== 100) throw new Error('non-preventable counted');
    await F.evaluate(d => { const i = RF.Store.list('fincident')[0]; RF.Store.put('fincident', Object.assign({}, i, {preventable:'Yes'})); }, d);
    const s2 = await F.evaluate(d => RF.driverScore(d), d); if(s2.comp.find(c => c[0] === 'Safety performance')[1] !== 75) throw new Error('preventable not counted');
    if(s2.comp.length !== 4) throw new Error('components');
    await F.evaluate(() => window.showTab('fdrivers')); await F.waitForTimeout(200); await F.click('[data-fdf]'); await F.waitForTimeout(200);
    const m = await F.textContent('#rfModal'); for(const x of ['Fuel efficiency', 'Trip documentation', 'Defect reporting compliance', 'Safety performance', 'Vehicle assignment history', 'Training']) if(!m.includes(x)) throw new Error('driver file missing ' + x);
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  });
  await step('cost of ownership and repair-versus-replacement flag', async () => {
    await F.evaluate(C => { const t = RF.Store.get('truck', C); RF.Store.put('truck', Object.assign({}, t, {cost:6000000, purchaseDate:'2019-01-10', lifeYears:6, residualPct:15}));
      RF.Store.put('fcost', {vehicleId:C, date:new Date().toISOString().slice(0, 10), category:'Insurance premium', amount:250000}); }, C);
    const c = await F.evaluate(C => RF.tco(RF.Store.get('truck', C)), C);
    if(Math.round(c.depYear) !== 850000 || c.ins !== 250000 || c.book !== 900000) throw new Error(JSON.stringify(c).slice(0, 300));
    const fl = await F.evaluate(C => RF.replacementFlags()[C], C); if(!fl || !fl.some(x => /past its planned life/.test(x))) throw new Error(JSON.stringify(fl));
    await F.evaluate(() => { window.showTab('freports'); }); await F.waitForTimeout(200); await F.click('[data-seg=freports][data-k=tco]'); await F.waitForTimeout(300);
    const t = await F.textContent('#view-freports'); if(!t.includes('requires a repair-versus-replacement assessment') || !t.includes('Annual vehicle cost comparison')) throw new Error(t.slice(0, 300));
    await F.screenshot({path:'/tmp/f8-tco.png', fullPage:true});
  });

  await step('inspection: nothing pre-ticked, every item answered, no N/A on safety items, fail needs a note, PIN and odometer required', async () => {
    const V = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'RF-040').id);
    await F.evaluate(() => { const d = RF.Store.list('fdriver').find(x => x.name === 'Ada Driver'); RF.Store.put('fdriver', Object.assign({}, d, {pin:'2468'})); });
    await F.evaluate(v => RF.dailyCheck(v), V); await F.waitForTimeout(200);
    const st = await F.evaluate(() => [document.querySelector('#dcCnt').textContent, document.querySelectorAll('[data-dcv].on').length, document.querySelector('#dcSave').disabled, !!document.querySelector('[data-dci="Brakes"] [data-dcv="N/A"]'), !!document.querySelector('[data-dci="Horn"] [data-dcv="N/A"]')]);
    if(!/^0 of \d+ items completed$/.test(st[0]) || st[1] !== 0 || !st[2] || st[3] || !st[4]) throw new Error(JSON.stringify(st));
    await F.selectOption('#dcD', {label:'Ada Driver'}); await F.fill('#dcK', '10600');
    const rows = await F.$$eval('[data-dci]', r => r.map(x => x.dataset.dci));
    for(const r of rows) await F.click(`[data-dci="${r}"] [data-dcv="${r === 'Horn' ? 'Fail' : r === 'First-aid kit' ? 'N/A' : 'Pass'}"]`);
    if(!(await F.$eval('#dcSave', b => b.disabled))) throw new Error('fail without a note accepted');
    await F.fill('[data-dcn="Horn"]', 'Horn not working'); if(await F.$eval('#dcSave', b => b.disabled)) throw new Error('still disabled');
    if(!(await F.isVisible('#dcPin'))) throw new Error('PIN not asked'); await F.fill('#dcPin', '1111'); await F.click('#dcSave'); await F.waitForTimeout(200); if(!(await F.isVisible('#dcSave'))) throw new Error('wrong PIN accepted');
    await F.fill('#dcPin', '2468'); await F.click('#dcSave'); await F.waitForTimeout(300);
    const c = await F.evaluate(v => RF.Store.list('fcheck').filter(c => c.vehicleId === v).pop(), V);
    if(c.items.Horn !== 'Fail' || c.items['First-aid kit'] !== 'N/A' || c.items.Brakes !== 'Pass' || c.safety || !/Horn: Horn not working/.test(c.defects) || c.km !== 10600) throw new Error(JSON.stringify(c).slice(0, 300));
  });
  await step('fuel engine: partial fills between full tanks (60 L / 500 km = 8.33 km/L), used everywhere', async () => {
    const V = await F.evaluate(() => { const t = RF.Store.put('truck', {plate:'FUEL 1', fleetNo:'RF-090', type:'Car', status:'active', km:9000, addedKm:9000, addedDate:'2026-01-01'}); return t.id; });
    await F.evaluate(V => { const P = RF.Store.put.bind(RF.Store), d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); P('ffuel', {vehicleId:V, date:d(6), km:10000, litres:60, cost:1, full:true}); P('ffuel', {vehicleId:V, date:d(4), km:10200, litres:20, cost:1, full:false}); P('ffuel', {vehicleId:V, date:d(2), km:10500, litres:40, cost:1, full:true}); }, V);
    const iv = await F.evaluate(V => RF.fuelIntervals(V).map(x => [x.km, x.litres, Math.round(x.kmpl * 100) / 100]), V); if(JSON.stringify(iv) !== '[[500,60,8.33]]') throw new Error(JSON.stringify(iv));
    await F.evaluate(() => { RF.setSeg('ffuel', 'fuel'); window.showTab('ffuel'); }); await F.waitForTimeout(300); if(!(await F.textContent('#view-ffuel')).includes('8.3 km/L')) throw new Error('fuel list not using the shared engine');
  });
  await step('odometer validated against earlier AND later readings; big jumps warn', async () => {
    const V = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'RF-090').id);
    const r = await F.evaluate(V => { const d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); return [RF.validateOdo(V, 10600, d(5)).error || '', RF.validateOdo(V, 9900, d(1)).error || '', RF.validateOdo(V, 10650, d(0)).error || '', RF.validateOdo(V, 25000, d(0)).warn || '']; }, V);
    if(!/HIGHER than the later/.test(r[0]) || !/LOWER than/.test(r[1]) || r[2] || !/more than this vehicle can normally cover/.test(r[3])) throw new Error(JSON.stringify(r));
  });
  await step('Robotik Fix invoice allocated across several vehicles; must add up to the total', async () => {
    const [A, B] = await F.evaluate(() => RF.Store.list('truck').slice(0, 2).map(t => t.id));
    await F.evaluate(([A, B]) => RF.allocateInvoice({invoice_no:'INV-900', invoice_total:100000, vehicleIds:[A, B], service:'repair', vehicles:'two'}), [A, B]); await F.waitForTimeout(200);
    const vals = await F.$$eval('[data-aiv]', i => i.map(x => N = x.value)); if(vals.join() !== '50000,50000') throw new Error(vals);
    await F.fill(`[data-aiv="${A}"]`, '70000'); await F.click('#aiSave'); await F.waitForTimeout(200); if(!(await F.isVisible('#aiSave'))) throw new Error('saved 120k against a 100k invoice');
    await F.fill(`[data-aiv="${B}"]`, '30000'); await F.click('#aiSave'); await F.waitForTimeout(300);
    const r = await F.evaluate(() => { const a = RF.invoiceAllocated({invoice_no:'INV-900', invoice_total:100000}); return [a.done, a.sum, a.n, a.recs.map(x => x.cost).sort().join()]; });
    if(JSON.stringify(r) !== JSON.stringify([true, 100000, 2, '30000,70000'])) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
