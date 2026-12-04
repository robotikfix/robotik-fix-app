const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  await ctx.route('https://vpic.nhtsa.dot.gov/**', r => r.fulfill({contentType:'application/json', body:JSON.stringify({Results:[{Make:'TOYOTA', Model:'Hilux', ModelYear:'2010', EngineCylinders:'4', DisplacementL:'2.5', FuelTypePrimary:'Diesel', TransmissionStyle:'Manual'}]})}));
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message)); F.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.open = () => ({document:{write(h){ window.__printed = (window.__printed || '') + h; }, close(){}, open(){}}, focus(){}}); window.confirm = () => true; window.prompt = () => 'please explain line 3'; RF.Store.saveSetting({pmAuto:{on:false}}); });
  const hc = s => F.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s);
  await step('starter catalogue and alias matching', async () => {
    const r = await F.evaluate(() => { const n = RF.pcSeed(); const m = x => (RF.pcMatch(x) || {}).name; return [n, m('Mobil Super 5W-30 engine oil'), m('OIL FILTER (TOYOTA)'), m('Front brake pads'), m('Labour - fit brake pads'), m('Coca cola')]; });
    if(r[0] < 25 || r[1] !== 'Engine oil' || r[2] !== 'Oil filter' || r[3] !== 'Brake pads (axle set)' || r[4] !== 'Labour: brake pads per axle' || r[5]) throw new Error(JSON.stringify(r));
  });
  await step('pasted invoice lines are understood', async () => {
    const r = await F.evaluate(() => ['2 x Brake pads @ 15000', 'Engine oil, 6, 4500', 'Labour brake pads 1.5 h @ 8000', 'Sundries 2500'].map(x => { const l = RF.parseLine(x); return [l.desc, l.qty, l.unit, l.kind || '', !!l.partId]; }));
    if(JSON.stringify(r) !== JSON.stringify([['Brake pads', 2, 15000, '', true], ['Engine oil', 6, 4500, '', true], ['Labour brake pads', 1.5, 8000, 'labour', true], ['Sundries', 1, 2500, '', false]])) throw new Error(JSON.stringify(r));
  });
  const ids = await F.evaluate(() => { const S = RF.Store, P = n => RF.pcMatch(n).id, d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), T = d(0);
    const v = S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Toyota Hilux', status:'active', fuelType:'Diesel (AGO)', addedKm:10000, addedDate:'2025-01-01', engineOilL:6, cylinders:4, axles:2, transmission:'manual'});
    const w = S.put('truck', {plate:'KJA 222 AA', fleetNo:'T-2', model:'Toyota Hilux', status:'active', fuelType:'Diesel (AGO)', addedKm:10000, addedDate:'2025-01-01'});
    [200, 150, 100].forEach((n, i) => S.put('fservice', {vehicleId:w.id, date:d(n), type:'Brakes', vendor:'Good Garage', cost:15000, km:20000 + i * 1000, lines:[{desc:'brake pads', partId:P('brake pads'), kind:'part', qty:1, unit:15000}], invoicePhotos:[{src:'x'}]}));
    S.put('fservice', {vehicleId:v.id, date:d(60), type:'Brakes', vendor:'Ade Motors', cost:15000, km:40000, lines:[{desc:'brake pads', partId:P('brake pads'), kind:'part', qty:1, unit:15000, warrantyMonths:6}], invoicePhotos:[{src:'x'}]});
    S.put('fservice', {vehicleId:v.id, date:d(3), type:'Repair', vendor:'Ade Motors', cost:5000, km:42900, lines:[{desc:'Wheel alignment', partId:P('wheel alignment'), kind:'labour', qty:1, unit:5000}], invoicePhotos:[{src:'x'}]});
    const q = S.put('fquote', {vehicleId:v.id, date:d(1), vendor:'Ade Motors', amount:5000, status:'approved', lines:[{desc:'Oil filter', partId:P('oil filter'), kind:'part', qty:1, unit:5000}]});
    const lines = [['Engine oil 15W-40', 'part', 9, 4500], ['Oil filter', 'part', 1, 6000], ['Oil filter', 'part', 1, 6000], ['Spark plug', 'part', 4, 2000], ['Front brake pads', 'part', 3, 25000], ['Labour oil service', 'labour', 3, 5000], ['Labour oil service', 'labour', 1, 5000], ['Wheel alignment', 'labour', 1, 5000], ['Sundries', 'other', 1, 2000]].map(([desc, kind, qty, unit]) => ({desc, kind, qty, unit, partId:(RF.pcMatch(desc) || {}).id || ''}));
    const cost = lines.reduce((a, l) => a + l.qty * l.unit, 0);
    const j = S.put('fservice', {vehicleId:v.id, date:T, type:'Repair', vendor:'Ade Motors', ref:'AM-77', cost, km:43000, lines, quoteId:q.id, invoicePhotos:[{src:'x'}]});
    return {v:v.id, j:j.id, q:q.id}; });
  await step('every line rule fires on the bad invoice', async () => {
    const t = await F.evaluate(id => RF.lineFlags(RF.Store.get('fservice', id)).map(f => f[1]), ids.j);
    const need = ['More engine oil than the vehicle holds', 'Same part twice on the invoice', 'Part does not fit this vehicle', 'More than the vehicle takes', 'Price above the same model', 'Replaced again under warranty', 'Labour hours above standard', 'Labour charged twice', 'Overlapping labour', 'Not on the approved quotation', 'Above the quotation line'];
    const miss = need.filter(x => !t.includes(x)); if(miss.length) throw new Error('missing ' + miss.join(', ') + ' | got ' + t.join('; '));
  });
  await step('report: register, recovery, workshop grades, vehicle report', async () => {
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300); await hc('[data-seg="freports"][data-k="maudit"]'); await F.waitForTimeout(900);
    const t = await F.textContent('#view-freports'); for(const x of ['COST RECOVERY', 'WORKSHOP OVERCHARGING', 'VEHICLE TECHNICAL AUDIT REPORTS', 'PRE-PAYMENT AUDIT SETTINGS', 'Ade Motors']) if(!t.includes(x)) throw new Error('missing ' + x);
    const g0 = await F.evaluate(() => RF.workshopScores('2000-01-01', '2100-01-01').find(x => x.k === 'Ade Motors')); if(g0.grade === 'D' || g0.flagged) throw new Error('v9.9: unconfirmed findings must not grade: ' + JSON.stringify(g0));
    const key = await F.evaluate(() => document.querySelector('[data-mar]').dataset.mar); await hc(`[data-mar="${key}"]`); await F.waitForTimeout(300);
    await F.selectOption('#rfF_2', 'recovered'); await F.fill('#rfF_4', '4500'); await F.fill('#rfF_5', 'credit note CN-12'); await hc('#rfMs'); await F.waitForTimeout(600);
    const rec = await F.evaluate(() => RF.registerRows('2000-01-01', '2100-01-01').filter(r => r.status === 'recovered').map(r => r.recovered)); if(rec[0] !== 4500) throw new Error(JSON.stringify(rec));
    if(!/Actually recovered/.test(await F.textContent('#maRec'))) throw new Error('kpi');
    const g1 = await F.evaluate(() => RF.workshopScores('2000-01-01', '2100-01-01').find(x => x.k === 'Ade Motors')); if(g1.flagged !== 1 || (g1.n < 5 ? g1.grade !== '—' : g1.grade === 'A')) throw new Error('grade after recovery ' + JSON.stringify(g1));
    const log = await F.evaluate(k => RF.Store.get('fservice', k.split('|')[0]).findingLog, key); if(!log || log.length !== 1 || log[0].status !== 'recovered') throw new Error('history ' + JSON.stringify(log));
    await F.evaluate(() => { window.__printed = ''; }); await hc('#maVprint'); const ph = await F.evaluate(() => window.__printed); if(!/Monthly technical audit/.test(ph) || !/Component life/.test(ph) || !/Replaced again under warranty/.test(ph)) throw new Error('vehicle print');
    await F.evaluate(() => { window.__printed = ''; }); await hc('#maPrint'); if(!/Workshop performance/.test(await F.evaluate(() => window.__printed))) throw new Error('consolidated print');
  });
  await step('pre-payment audit: held, queried, approved, paid', async () => {
    const id = await F.evaluate(() => { RF.Store.saveSetting({prepay:{on:true, threshold:10000}}); return RF.Store.put('fservice', {vehicleId:RF.Store.list('truck')[0].id, date:new Date().toISOString().slice(0, 10), type:'Repair', vendor:'Ade Motors', cost:20000}).id; });
    if(await F.evaluate(id => RF.Store.get('fservice', id).payStatus, id) !== 'awaiting') throw new Error('not held');
    await F.evaluate(() => window.showTab('fservice')); await F.waitForTimeout(300); await hc('[data-seg="fservice"][data-k="docs"]'); await F.waitForTimeout(500);
    if(!/PRE-PAYMENT TECHNICAL AUDIT \(1\)/.test(await F.textContent('#view-fservice'))) throw new Error('queue');
    await hc(`[data-ppq="${id}"]`); await F.waitForTimeout(300); await hc(`[data-ppa="${id}"]`); await F.waitForTimeout(300);
    if(await F.evaluate(id => RF.Store.get('fservice', id).payStatus, id) !== 'tech_ok' || await F.$(`[data-ppp="${id}"]`)) throw new Error('paid possible before finance approval');
    await hc(`[data-ppf="${id}"]`); await F.waitForTimeout(300); await hc(`[data-ppp="${id}"]`); await F.waitForTimeout(300);
    const s = await F.evaluate(id => RF.Store.get('fservice', id), id); if(s.payStatus !== 'paid' || s.payNote !== 'please explain line 3' || !s.approvals.tech || !s.approvals.fin) throw new Error(JSON.stringify([s.payStatus, s.payNote, s.approvals]));
  });
  await step('itemise screen: paste lines, catalogue matched, totals', async () => {
    const id = await F.evaluate(() => RF.Store.put('fservice', {vehicleId:RF.Store.list('truck')[0].id, date:new Date().toISOString().slice(0, 10), type:'Routine service', vendor:'In-house', cost:39000, payStatus:'paid'}).id);
    await F.evaluate(id => RF.itemise('fservice', id), id); await F.waitForTimeout(300);
    await hc('#itPasteB'); await F.fill('#itPaste', '6 x Engine oil @ 4500\nOil filter, 1, 6000\nLabour oil service 1 h @ 6000'); await hc('#itPasteGo'); await F.waitForTimeout(300);
    if(!/✓/.test(await F.textContent('#itSum'))) throw new Error(await F.textContent('#itSum'));
    await hc('#itSave'); await F.waitForTimeout(400);
    const L = await F.evaluate(id => RF.Store.get('fservice', id).lines.map(l => [l.qty, l.unit, !!l.partId, l.kind]), id);
    if(JSON.stringify(L) !== JSON.stringify([[6, 4500, true, 'part'], [1, 6000, true, 'part'], [1, 6000, true, 'labour']])) throw new Error(JSON.stringify(L));
  });
  await step('catalogue screen, vehicle specification and VIN decoding', async () => {
    await F.evaluate(() => window.showTab('fservice')); await hc('[data-seg="fservice"][data-k="catalog"]'); await F.waitForTimeout(500);
    if(!/PARTS CATALOGUE/.test(await F.textContent('#view-fservice'))) throw new Error('screen');
    const loc = await F.evaluate(() => RF.vinLocal('JTEBU5JR8A5012345')); if(loc.make !== 'Toyota' || loc.year !== 2010) throw new Error(JSON.stringify(loc));
    const vid = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'T-2').id); await hc(`[data-pcv="${vid}"]`); await F.waitForTimeout(300);
    await F.fill('#rfF_0', 'JTEBU5JR8A5012345'); await hc('#spVin'); await F.waitForTimeout(800);
    const r = await F.textContent('#spVinR'); if(!/Toyota/.test(r) || !/NHTSA/.test(r)) throw new Error(r);
    await hc('#rfMs'); await F.waitForTimeout(400); const t = await F.evaluate(id => RF.Store.get('truck', id), vid); if(t.vin !== 'JTEBU5JR8A5012345' || t.cylinders !== 4) throw new Error(JSON.stringify([t.vin, t.cylinders]));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
