// v9.7 technical auditor controls: grades, positions, clean benchmarks, verified specifications, recovery counted once, fuel reversals
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.confirm = () => true; window.prompt = () => 'separate jobs, test data'; RF.Store.saveSetting({pmAuto:{on:false}}); RF.pcSeed(); });
  const ids = await F.evaluate(() => { const S = RF.Store, P = n => RF.pcMatch(n).id, d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const v = S.put('truck', {plate:'KJA 1 AA', fleetNo:'A-1', model:'Toyota Hilux', status:'active', fuelType:'Diesel (AGO)', engineOilL:6}).id;
    const L = (n, u, grade, pos, extra) => Object.assign({desc:n, partId:P(n), kind:'part', qty:1, unit:u, grade:grade || '', pos:pos || ''}, extra || {});
    [300, 250, 200].forEach(n => S.put('fservice', {vehicleId:v, date:d(n), type:'Brakes', vendor:'A', cost:10000, payStatus:'paid', lines:[L('brake pads', 10000, 'aftermarket')]}));
    S.put('fservice', {vehicleId:v, date:d(1), type:'Brakes', vendor:'B', cost:90000, payStatus:'awaiting', lines:[L('brake pads', 90000, 'aftermarket')]});   // unverified: not a benchmark
    S.put('fservice', {vehicleId:v, date:d(0), type:'Brakes', vendor:'C', cost:95000, payStatus:'paid', lines:[L('brake pads', 95000, 'aftermarket')]});    // after the invoices below: not a benchmark for them
    const g = S.put('fservice', {vehicleId:v, date:d(5), type:'Brakes', vendor:'D', cost:20000, lines:[L('brake pads', 20000, 'genuine')]}).id;
    const a = S.put('fservice', {vehicleId:v, date:d(5), type:'Brakes', vendor:'E', cost:20000, lines:[L('brake pads', 20000, 'aftermarket')]}).id;
    const shock1 = S.put('fservice', {vehicleId:v, date:d(40), type:'Suspension', vendor:'F', cost:30000, payStatus:'paid', km:50000, lines:[L('shock absorber', 30000, 'aftermarket', 'FL')]}).id;
    const shockR = S.put('fservice', {vehicleId:v, date:d(10), type:'Suspension', vendor:'F', cost:30000, km:51000, lines:[L('shock absorber', 30000, 'aftermarket', 'FR')]}).id;
    const shockL = S.put('fservice', {vehicleId:v, date:d(9), type:'Suspension', vendor:'F', cost:30000, km:51100, lines:[L('shock absorber', 30000, 'aftermarket', 'FL')]}).id;
    const oil = S.put('fservice', {vehicleId:v, date:d(3), type:'Service', vendor:'G', cost:40500, lines:[{desc:'Engine oil', partId:P('engine oil'), kind:'part', qty:9, unit:4500}]}).id;
    return {v, g, a, shockR, shockL, oil}; });
  const titles = id => F.evaluate(id => RF.lineFlags(RF.Store.get('fservice', id)).map(f => f[0] + ' ' + f[1] + ' | ' + f[2]), id);
  await step('genuine and aftermarket prices are compared separately (L18)', async () => {
    const g = await titles(ids.g), a = await titles(ids.a);
    if(g.some(x => /price/i.test(x))) throw new Error('genuine compared with aftermarket: ' + g.join(' / '));
    if(!a.some(x => /Excessive price|Price above/.test(x))) throw new Error('aftermarket not flagged: ' + a.join(' / '));
  });
  await step('benchmarks leave out unverified, later and own-invoice prices (B06–B08)', async () => {
    const a = (await titles(ids.a)).find(x => /Excessive price|Price above/.test(x)) || ''; if(!/history .?10,000|usually .?10,000/.test(a.replace(/₦/g, '')) || !/3 aftermarket purchases/.test(a)) throw new Error(a);
  });
  await step('left and right are different components: no false early-replacement alarm (L19)', async () => {
    const r = await titles(ids.shockR), l = await titles(ids.shockL);
    if(r.some(x => /too early/.test(x))) throw new Error('FR flagged: ' + r.join(' / ')); if(!l.some(x => /too early/.test(x))) throw new Error('FL not flagged: ' + l.join(' / '));
  });
  await step('estimated engine oil capacity exceeded: advisory only (L20); serious only when that figure is verified (v9.9)', async () => {
    let o = (await titles(ids.oil)).find(x => /engine oil than/.test(x)) || ''; if(!/^1 /.test(o) || !/advisory/.test(o)) throw new Error(o);
    await F.evaluate(v => RF.Store.put('truck', Object.assign({}, RF.Store.get('truck', v), {specVerified:true, specSource:'owner manual'})), ids.v);
    o = (await titles(ids.oil)).find(x => /engine oil than/.test(x)) || ''; if(!/^1 /.test(o)) throw new Error('v9.9: a blanket "verified" alone must stay advisory: ' + o);
    await F.evaluate(v => RF.Store.put('truck', Object.assign({}, RF.Store.get('truck', v), {engineOilL:6, specChecks:{engineOilL:true}, specSource:'owner manual'})), ids.v);
    o = (await titles(ids.oil)).find(x => /engine oil than/.test(x)) || ''; if(!/^3 /.test(o) || !/verified specification/.test(o)) throw new Error('oil figure verified: ' + o);
  });
  await step('several findings on one line: recovery counted once (L21)', async () => {
    const r = await F.evaluate(() => { const S = RF.Store, P = RF.pcMatch('brake pads').id, v = S.list('truck')[0].id, d = new Date().toISOString().slice(0, 10);
      const q = S.put('fquote', {vehicleId:v, date:d, vendor:'H', amount:10000, status:'approved', lines:[{desc:'brake pads', partId:P, kind:'part', qty:1, unit:10000}]});
      const s = S.put('fservice', {vehicleId:v, date:d, type:'Brakes', vendor:'H', cost:60000, quoteId:q.id, lines:[{desc:'brake pads', partId:P, kind:'part', qty:1, unit:60000, grade:'aftermarket'}]});
      const fl = RF.lineFlags(S.get('fservice', s.id)), rows = RF.registerRows(d, d).filter(x => x.svc.id === s.id);
      return {n:fl.filter(f => N0(f[3]) > 0).length, sum:fl.reduce((a, f) => a + Math.max(0, +f[3] || 0), 0), once:RF.recoverOnce(S.get('fservice', s.id), fl), reg:rows.reduce((a, x) => a + x.recover, 0), shared:rows.filter(x => x.shared).length};
      function N0(x){ return +x || 0; } });
    if(r.n < 2 || r.once > 60000 || r.once >= r.sum || Math.abs(r.reg - r.once) > 1 || !r.shared) throw new Error(JSON.stringify(r));
  });
  await step('fuel card reversal leaves no expenditure; partial refund leaves the rest (L02, L03)', async () => {
    const r = await F.evaluate(() => { const S = RF.Store, v = S.list('truck')[0].id, d = new Date().toISOString().slice(0, 10);
      const a = S.put('ffuel', {vehicleId:v, date:d, cardDate:d, litres:40, cost:48000, cardRef:'API:X:1', cardAmount:0, cardStatus:'reversed', source:'card'});
      const b = S.put('ffuel', {vehicleId:v, date:d, cardDate:d, litres:40, cost:48000, cardRef:'API:X:2', cardAmount:30000, cardStatus:'refunded'});
      const ce = id => RF.costEntries ? null : null; const E = RF.erpEntries(d, d); return {a:(E.find(e => e.src === a.id) || {}).lines, b:(E.find(e => e.src === b.id) || {lines:[]}).lines.map(l => l.amount)}; });
    if(!r.a || r.a.length !== 0 || JSON.stringify(r.b) !== '[30000]') throw new Error(JSON.stringify(r));
  });
  await step('same tyre purchase entered as a service and a tyre record: stopped (L04)', async () => {
    const r = await F.evaluate(() => { let asked = 0; window.confirm = () => { asked++; return false; }; const S = RF.Store, v = S.list('truck')[0].id, d = new Date().toISOString().slice(0, 10);
      S.put('fservice', {vehicleId:v, date:d, type:'Tyres', vendor:'Tyre Hub', cost:240000}); let saved = true; try{ S.put('tyreevent', {truckId:v, date:d, action:'fit', pos:'FL', cost:240000}); }catch(e){ saved = false; } window.confirm = () => true; return {asked, saved}; });
    if(r.asked !== 1 || r.saved) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
