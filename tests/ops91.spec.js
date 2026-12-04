const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2, acceptDownloads:true});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [];
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message)); F.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}, open(){}}, focus(){}}; }; window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; window.prompt = () => 'separate purchase'; RF.Store.saveSetting({pmAuto:{on:false}}); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const closeM = () => F.evaluate(() => document.getElementById('rfModal') && document.getElementById('rfModal').classList.remove('on'));
  const T = await F.evaluate(() => new Date().toISOString().slice(0, 10));
  const ids = await F.evaluate(() => { const S = RF.Store; const d = S.put('fdriver', {name:'Tunde Bello', licExp:'2030-01-01', licClass:'E', pin:'1234'});
    const v1 = S.put('truck', {plate:'KJA 101 AA', fleetNo:'T-1', model:'Toyota Hilux', year:2019, type:'Truck', status:'active', addedKm:10000, addedDate:'2026-01-01', branch:'Lagos', dept:'Logistics'});
    const v2 = S.put('truck', {plate:'ABJ 202 BB', fleetNo:'C-2', model:'Toyota Camry', year:2020, type:'Car', status:'active', addedKm:50000, addedDate:'2026-01-01', branch:'Abuja', dept:'Sales'}); return {d:d.id, v1:v1.id, v2:v2.id}; });

  await step('sha-256 matches the standard', async () => { const h = await F.evaluate(() => RF.sha256Hex('abc')); if(h !== 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad') throw new Error(h); });
  await step('driver PIN is stored only as a salted hash; 5 wrong PINs lock the driver', async () => {
    const r = await F.evaluate(id => { const d = RF.Store.get('fdriver', id), p = RF.Store.get('fpin', 'pin_' + id); return [d.pin, !!p, p && p.hash !== '1234' && p.hash.length === 64, JSON.stringify(d).includes('1234')]; }, ids.d);
    if(r[0] !== '•' || !r[1] || !r[2] || r[3]) throw new Error(JSON.stringify(r));
    const m = await F.evaluate(id => { const d = RF.Store.get('fdriver', id); localStorage.removeItem('rf3_pinfail_' + id); const ok = RF.pinMatch(d, '1234'); const bad = []; for(let i = 0; i < 5; i++) bad.push(RF.pinMatch(d, '0000')); const locked = RF.pinMatch(d, '1234'); localStorage.removeItem('rf3_pinfail_' + id); return [ok, bad.some(Boolean), locked]; }, ids.d);
    if(!m[0] || m[1] || m[2]) throw new Error(JSON.stringify(m));
  });
  await step('role editor: permission ticks are saved on the role', async () => {
    await F.evaluate(() => RF.roleEditor()); await F.waitForTimeout(300);
    if(!(await F.$('#rlPerms'))) throw new Error('no permissions list');
    await F.fill('#rlName', 'Fuel clerk'); await F.evaluate(() => { document.querySelectorAll('#rlPerms input').forEach(i => { i.checked = i.value === 'costs'; }); }); await F.click('#rlSave'); await F.waitForTimeout(400);
    const r = await F.evaluate(() => RF.Store.list('role').find(x => x.name === 'Fuel clerk')); if(!r || JSON.stringify(r.perms) !== '["costs"]') throw new Error(JSON.stringify(r)); await closeM();
  });
  await step('encrypted backup: round trip with the passphrase, refused with a wrong one', async () => {
    const r = await F.evaluate(async () => { const txt = await RF.encryptBackup('correct horse battery'); const j = JSON.parse(txt); const plain = txt.includes('KJA 101'); const back = await RF.decryptBackup(txt, 'correct horse battery'); let wrong = ''; try{ await RF.decryptBackup(txt, 'nope nope nope'); }catch(e){ wrong = e.message; }
      return [j.cipher, plain, (back.records.truck || []).length, wrong]; });
    if(r[0] !== 'AES-256-GCM' || r[1] || r[2] !== 2 || !/Wrong passphrase/.test(r[3])) throw new Error(JSON.stringify(r));
  });
  await step('odometer: a reading lower than an earlier one is flagged and corrected with a reason', async () => {
    const f = await F.evaluate(i => { const S = RF.Store; S.put('ffuel', {vehicleId:i.v1, date:'2026-11-01', litres:40, cost:40000, km:12000}); const bad = S.put('ffuel', {vehicleId:i.v1, date:'2026-11-05', litres:30, cost:31000, km:1250, receiptNo:'R2'}); return [RF.odoFlags(i.v1).length, bad.id]; }, ids);
    if(f[0] !== 1) throw new Error('flags ' + f[0]);
    await F.evaluate(i => RF.odoModal(i.v1), ids); await F.waitForTimeout(300);
    const t = await F.textContent('#rfModal'); if(!/lower than the fuel/.test(t)) throw new Error(t.slice(0, 300));
    await F.evaluate(() => { window.__p = ['12500', 'typing mistake']; }); await F.evaluate(() => { const orig = window.prompt; });
    await F.evaluate(i => { const r = RF.odoReadings(i.v1).find(x => x.km === 1250); const o = RF.Store.put('fodo', {vehicleId:i.v1, kind:r.kind, recordId:r.id, field:r.field, src:r.src, date:r.date, wrongKm:1250, rightKm:12500, reason:'typing mistake', by:'Test', at:new Date().toISOString(), status:'requested'}); RF.applyOdo(o.id); }, ids);
    const after = await F.evaluate(([i, id]) => [RF.Store.get('ffuel', id).km, RF.odoFlags(i.v1).length, RF.Store.list('fodo')[0].status], [ids, f[1]]); if(after[0] !== 12500 || after[1] !== 0 || after[2] !== 'applied') throw new Error(JSON.stringify(after)); await closeM();
  });
  await step('duplicate expenditure is stopped unless a reason is given', async () => {
    const r = await F.evaluate(i => { const S = RF.Store; S.put('fcost', {vehicleId:i.v2, date:'2026-12-01', category:'Tolls & parking', amount:5000});
      window.confirm = () => false; let blocked = false; try{ S.put('fcost', {vehicleId:i.v2, date:'2026-12-01', category:'Tolls & parking', amount:5000}); }catch(e){ blocked = true; }
      window.confirm = () => true; window.prompt = () => 'second toll gate'; const ok = S.put('fcost', {vehicleId:i.v2, date:'2026-12-01', category:'Tolls & parking', amount:5000});
      S.put('ffuel', {vehicleId:i.v2, date:'2026-11-20', litres:20, cost:19000, receiptNo:'RC-0002'}); let sameReceipt = false; window.confirm = () => false; try{ S.put('ffuel', {vehicleId:i.v2, date:'2026-12-02', litres:25, cost:24000, receiptNo:'rc-0002'}); }catch(e){ sameReceipt = true; } window.confirm = () => true;
      return [blocked, ok.dupOverride && ok.dupOverride.reason, sameReceipt, S.list('fcost').length]; }, ids);
    if(!r[0] || r[1] !== 'second toll gate' || !r[2] || r[3] !== 2) throw new Error(JSON.stringify(r));
  });
  await step('bulk import of vehicles from CSV: new and updated, dates read', async () => {
    await F.evaluate(() => { window.showTab('fvehicles'); }); await F.waitForTimeout(300); await F.click('#fvImp'); await F.waitForTimeout(200);
    const csv = 'Registration no.,Fleet / unit no.,Make & model,Year,Type,Odometer (km),Insurance expires,Main driver (name),Branch,Department\nLSR 303 CC,V-3,Toyota Hiace,2018,Van / bus,"98,000",31/03/2027,Tunde Bello,Lagos,Logistics\nKJA 101 AA,,,,,,15/01/2027,,,\n,V-9,Nissan Urvan,,,,,,,\n';
    await F.setInputFiles('#imF', {name:'v.csv', mimeType:'text/csv', buffer:Buffer.from(csv)}); await F.waitForTimeout(400);
    const p = await F.textContent('#imPrev'); if(!/1 new, 1 to update, 1 with problems/.test(p)) throw new Error(p.slice(0, 200));
    await F.click('#imGo'); await F.waitForTimeout(500);
    const r = await F.evaluate(i => { const v3 = RF.Store.list('truck').find(t => t.plate === 'LSR 303 CC'); return [v3 && v3.insExp, v3 && v3.km, v3 && v3.driverId === i.d, RF.Store.get('truck', i.v1).insExp, RF.Store.get('truck', i.v1).model]; }, ids);
    if(r[0] !== '2027-03-31' || r[1] !== 98000 || !r[2] || r[3] !== '2027-01-15' || r[4] !== 'Toyota Hilux') throw new Error(JSON.stringify(r));
  });
  await step('branches: the branch filter limits every list', async () => {
    await F.evaluate(() => { RF.Store.saveSetting({fleetBranches:['Lagos', 'Abuja']}); sessionStorage.setItem('rf3_branch', 'Abuja'); window.showTab('fvehicles'); }); await F.waitForTimeout(400);
    const t = await F.textContent('#view-fvehicles'); if(!/VEHICLES \(1\)/.test(t) || !/ABJ 202 BB/.test(t) || /KJA 101 AA/.test(t)) throw new Error(t.slice(0, 200));
    if(!(await F.$('#fvBr'))) throw new Error('no branch selector');
    await F.evaluate(() => { sessionStorage.removeItem('rf3_branch'); });
    const cc = await F.evaluate(i => RF.Store.put('ffuel', {vehicleId:i.v2, date:'2026-12-03', litres:10, cost:9500, km:50100}).costCentre, ids); if(cc !== 'Sales') throw new Error('cost centre ' + cc);
  });
  await step('automatic preventive maintenance work order, raised once', async () => {
    const r = await F.evaluate(i => { const S = RF.Store; S.put('truck', Object.assign({}, S.get('truck', i.v1), {svcBaseKm:1000, svcBaseDate:'2025-01-01'})); S.saveSetting({pmAuto:{on:true}}); const a = RF.pmScan(), b = RF.pmScan(); const w = S.list('freq').filter(x => x.auto); S.saveSetting({pmAuto:{on:false}}); return [a > 0, b, w.length > 0, w[0] && /Preventive maintenance/.test(w[0].fault)]; }, ids);
    if(!r[0] || r[1] !== 0 || !r[2] || !r[3]) throw new Error(JSON.stringify(r));
  });
  await step('checklist builder: trucks get their own checklist with a safety item', async () => {
    await F.evaluate(() => RF.Store.saveSetting({checkTemplates:[{id:'ct_truck', name:'Truck pre-trip', types:['Truck'], items:[{n:'Air brakes', s:true}, {n:'Fifth wheel lock', s:true}, {n:'Load secured', s:false}]}]}));
    await F.evaluate(i => RF.dailyCheck(i.v1), ids); await F.waitForTimeout(300);
    let t = await F.textContent('#rfModal'); if(!/Truck pre-trip/.test(t) || !/Air brakes/.test(t) || /Wipers/.test(t)) throw new Error(t.slice(0, 300));
    await closeM(); await F.evaluate(i => RF.dailyCheck(i.v2), ids); await F.waitForTimeout(300); t = await F.textContent('#rfModal'); if(!/Wipers/.test(t) || /Air brakes/.test(t)) throw new Error('car: ' + t.slice(0, 200)); await closeM();
  });
  await step('parts: stock, issue to a vehicle (maintenance cost), purchase request approved and received', async () => {
    const r = await F.evaluate(i => { const S = RF.Store; const p = S.put('fpart', {name:'Oil filter', qty:3, min:2, unitCost:4500}); return p.id; }, ids);
    await F.evaluate(id => RF.issuePart(id), r); await F.waitForTimeout(200); await F.selectOption('#rfF_0', ids.v1); await F.fill('#rfF_1', '2'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const a = await F.evaluate(([id, v]) => [RF.Store.get('fpart', id).qty, RF.Store.list('fservice').find(s => s.partUse && s.vehicleId === v).cost], [r, ids.v1]); if(a[0] !== 1 || a[1] !== 9000) throw new Error(JSON.stringify(a));
    await F.evaluate(() => RF.editPO()); await F.waitForTimeout(200); if(!/Oil filter/.test(await F.textContent('#poRows'))) throw new Error('low part not proposed'); await F.click('#poSave'); await F.waitForTimeout(300);
    const po = await F.evaluate(() => RF.Store.list('fpo')[0]); await F.evaluate(id => RF.editPO(id), po.id); await F.waitForTimeout(200); await F.click('#poApp'); await F.waitForTimeout(300);
    await F.evaluate(id => RF.editPO(id), po.id); await F.waitForTimeout(200); await F.click('#poRcv'); await F.waitForTimeout(300);
    const b = await F.evaluate(([id, pid]) => [RF.Store.get('fpart', id).qty, RF.Store.get('fpo', pid).status], [r, po.id]); if(b[1] !== 'received' || b[0] !== 1 + po.items[0].qty) throw new Error(JSON.stringify(b));
  });
  await step('motor pool: request, approve with clash check, check out and in (trip logged)', async () => {
    if(!(await F.$('#rfTab_fpool'))) throw new Error('no Bookings tab');
    const b = await F.evaluate(i => { const S = RF.Store, f = new Date(Date.now() + 2 * 36e5).toISOString().slice(0, 16), t = new Date(Date.now() + 6 * 36e5).toISOString().slice(0, 16);
      const x = S.put('fbook', {requester:'Ada (Sales)', from:f, to:t, purpose:'Client visit', destination:'Ikeja', status:'requested'}); const y = S.put('fbook', {requester:'Bola', from:f, to:t, purpose:'Bank', status:'approved', vehicleId:i.v2}); return [x.id, RF.bookOverlap(x, i.v2).length]; }, ids);
    if(b[1] !== 1) throw new Error('clash not found');
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(300); if(!/Waiting for approval \(1\)/.test(await F.textContent('#view-fpool'))) throw new Error('not listed');
    await F.evaluate(id => RF.editBooking(id), b[0]); await F.waitForTimeout(200);
    const opts = await F.$$eval('#bkV option', o => o.map(x => x.textContent)); if(opts.some(o => /ABJ 202/.test(o))) throw new Error('booked vehicle offered: ' + opts);
    await F.selectOption('#bkV', ids.v1); await F.click('#bkApp'); await F.waitForTimeout(300);
    await F.evaluate(id => RF.editBooking(id), b[0]); await F.waitForTimeout(200); await F.fill('#bkK', '12600'); await F.click('#bkOut'); await F.waitForTimeout(300);
    await F.evaluate(id => RF.editBooking(id), b[0]); await F.waitForTimeout(200); await F.fill('#bkK', '12680'); await F.click('#bkIn'); await F.waitForTimeout(300);
    const r = await F.evaluate(id => [RF.Store.get('fbook', id).status, (RF.Store.list('ftrip').find(t => t.bookingId === id) || {}).endKm], b[0]); if(r[0] !== 'returned' || r[1] !== 12680) throw new Error(JSON.stringify(r));
  });
  await step('accounting journal is balanced and carries cost centres', async () => {
    const r = await F.evaluate(() => { const L = RF.journalLines('2026-01-01', '2026-12-31'); return [L.length, L.reduce((a, l) => a + l.dr - l.cr, 0), L.some(l => l.cc === 'Sales'), L.some(l => l.acc === '6100')]; });
    if(!r[0] || Math.abs(r[1]) > 0.001 || !r[2] || !r[3]) throw new Error(JSON.stringify(r));
    await F.evaluate(() => { window.showTab('freports'); }); await F.waitForTimeout(300); await F.click('#view-freports [data-k="acct"]'); await F.waitForTimeout(300);
    if(!/ACCOUNTING EXPORT/.test(await F.textContent('#view-freports'))) throw new Error('no view');
  });
  await step('report builder: fuel by vehicle and by cost centre', async () => {
    const r = await F.evaluate(() => { const a = RF.rbRun({ds:'fuel', group:'cc', measures:['cost', 'litres'], from:'2026-01-01', to:'2026-12-31'}); return a.rows.map(x => x.k + '=' + x.vals[0]).join(','); });
    if(!/Logistics=71000/.test(r) || !/Sales=28500/.test(r)) throw new Error(r);
    await F.click('#view-freports [data-k="builder"]'); await F.waitForTimeout(300); if(!/REPORT BUILDER/.test(await F.textContent('#view-freports'))) throw new Error('no builder');
  });
  await step('insurance claim register', async () => {
    const id = await F.evaluate(i => RF.Store.put('fincident', {no:'INC-1', vehicleId:i.v1, when:'2026-11-20T10:00', type:'Accident / collision', desc:'Rear bumper', estimate:250000, status:'open'}).id, ids);
    await F.evaluate(id => RF.editClaim(id), id); await F.waitForTimeout(200);
    await F.selectOption('#rfF_0', 'Claim filed'); await F.fill('#rfF_1', 'AXA Mansard'); await F.fill('#rfF_3', 'CLM-77'); await F.fill('#rfF_4', '2026-10-25'); await F.fill('#rfF_7', '250000'); await F.fill('#rfF_8', '25000');
    await F.check('[data-cdoc="Police report"]'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const c = await F.evaluate(id => RF.claimOf(RF.Store.get('fincident', id)), id); if(c.status !== 'Claim filed' || c.claimed !== 250000 || !c.docs.includes('Police report')) throw new Error(JSON.stringify(c));
    const al = await F.evaluate(() => RF.fleetAlerts().some(a => /Claim CLM-77/.test(a.text))); if(!al) throw new Error('no follow-up alert');
  });
  await step('recalls and warranty', async () => {
    await F.evaluate(i => { const S = RF.Store; S.put('frecall', {vehicleId:i.v2, campaign:'20V-123', component:'Airbag', summary:'Inflator may rupture', status:'open'}); S.put('truck', Object.assign({}, S.get('truck', i.v2), {warrantyExp:new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10)})); }, ids);
    const a = await F.evaluate(() => RF.fleetAlerts().filter(x => /recall 20V-123|warranty ends/.test(x.text)).length); if(a !== 2) throw new Error('alerts ' + a);
    await F.evaluate(i => RF.recallModal(i.v2), ids); await F.waitForTimeout(200); const t = await F.textContent('#rfModal'); if(!/Airbag/.test(t) || !/Vehicle warranty/.test(t)) throw new Error(t.slice(0, 200));
    const m = await F.evaluate(i => RF.makeModelYear(RF.Store.get('truck', i.v2)), ids); if(m.make !== 'Toyota' || m.model !== 'Camry' || m.year !== 2020) throw new Error(JSON.stringify(m)); await closeM();
  });
  await step('Setup shows the audit & backup card (local: backup file only)', async () => {
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(600); const t = await F.textContent('#rfSec91'); if(!/Encrypted backup file/.test(t) || !(await F.$('#secEnc'))) throw new Error(t.slice(0, 200));
    if(!(await F.$('#rfOrg91'))) throw new Error('no branches card');
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
