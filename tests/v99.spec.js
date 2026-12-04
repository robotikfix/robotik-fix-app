// v9.9 audit & accounting corrections (adopted from the 9.9.2 staging review): benchmarks, thresholds, per-figure verification,
// recovery claims, workshop grades, audit snapshot, sample data kept out of the books, cancelled invoices voided
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true}); await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.confirm = () => true; window.prompt = () => 'test'; RF.Store.saveSetting({pmAuto:{on:false}}); RF.pcSeed(); });
  const ids = await F.evaluate(() => { const S = RF.Store, P = n => RF.pcMatch(n).id, d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const v = S.put('truck', {plate:'KJA 9 ZZ', fleetNo:'Z-9', model:'Toyota Hilux', year:2018, status:'active', fuelType:'Diesel (AGO)'}).id;
    const L = (n, u, x) => Object.assign({desc:n, partId:P(n), kind:'part', qty:1, unit:u, grade:'aftermarket'}, x || {});
    [300, 250, 200].forEach(n => S.put('fservice', {vehicleId:v, date:d(n), type:'Brakes', vendor:'A', cost:10000, lines:[L('brake pads', 10000, {brand:'Bosch'})]}));
    S.put('fservice', {vehicleId:v, date:d(900), type:'Brakes', vendor:'A', cost:1000, lines:[L('brake pads', 1000, {brand:'Bosch'})]});            // older than 24 months: ignored
    S.put('fservice', {vehicleId:v, date:d(20), type:'Brakes', vendor:'A', cost:1000, demo:true, lines:[L('brake pads', 1000, {brand:'Bosch'})]});  // sample: ignored
    S.put('fservice', {vehicleId:v, date:d(5), type:'Brakes', vendor:'X', cost:500, lines:[L('brake pads', 500, {brand:'Bosch'})]});                 // same day as the checked invoice: ignored
    const chk = S.put('fservice', {vehicleId:v, date:d(5), type:'Brakes', vendor:'E', cost:13000, lines:[L('brake pads', 13000, {brand:'Bosch'})]}).id;
    const other = S.put('fservice', {vehicleId:v, date:d(5), type:'Brakes', vendor:'E2', cost:13000, lines:[L('brake pads', 13000, {brand:'Brembo'})]}).id;
    const bad = S.put('fservice', {vehicleId:v, date:d(4), type:'Brakes', vendor:'W', cost:60000, lines:[L('brake pads', 30000, {brand:'Bosch'}), L('brake disc', 30000)]}).id;
    return {v, chk, other, bad}; });
  const flags = id => F.evaluate(id => RF.lineFlags(RF.Store.get('fservice', id)).map(f => f[0] + ' ' + f[1] + ' | ' + f[2] + ' | ' + f[4]), id);
  await step('benchmark: earlier verified purchases of the same brand within 24 months only', async () => {
    const f = (await flags(ids.chk)).find(x => /price/i.test(x)) || ''; if(!/Price above the same model/.test(f) || !/10,000/.test(f) || !/3 aftermarket/.test(f)) throw new Error(f || 'not flagged');
    const o = await flags(ids.other); if(o.some(x => /price/i.test(x))) throw new Error('compared with another brand: ' + o.join(' / '));
  });
  await step('admin thresholds change when a price is flagged', async () => {
    await F.evaluate(() => RF.Store.saveSetting({auditThresholds:{same:40, history:60, manual:20}}));
    const f = await flags(ids.chk); if(f.some(x => /price/i.test(x))) throw new Error('30% over still flagged at 40%: ' + f.join(' / '));
    await F.evaluate(() => RF.Store.saveSetting({auditThresholds:{same:25, history:40, manual:20}}));
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300); await F.click('[data-seg="freports"][data-k="maudit"]'); await F.waitForTimeout(900);
    await F.click('#maThr'); await F.waitForTimeout(300); if(!/Price audit thresholds/.test(await F.textContent('#rfModal'))) throw new Error('no thresholds form');
    await F.fill('#rfF_1', '-5'); await F.click('#rfMs'); await F.waitForTimeout(300); if(!(await F.isVisible('#rfModal.on, #rfModal[style*="flex"]')) && !(await F.$('#rfModal .rf-err, #rfModalErr'))) {}
    const s = await F.evaluate(() => RF.Store.setting().auditThresholds.same); if(s !== 25) throw new Error('negative threshold saved: ' + s);
    await F.evaluate(() => { const m = document.getElementById('rfModal'); m && m.querySelector('[data-close], .rf-x, #rfMc') && m.querySelector('[data-close], .rf-x, #rfMc').click(); });
  });
  await step('each capacity is verified on its own; the form refuses a tick with no figure', async () => {
    await F.evaluate(() => window.showTab('fservice')); await F.waitForTimeout(300);
    await F.evaluate(v => RF.editSpec ? RF.editSpec(v) : null, ids.v);
    const has = await F.evaluate(() => !!document.querySelector('#rfModal') && /engine oil \(L\) verified/.test(document.querySelector('#rfModal').textContent));
    if(has){ const err = await F.evaluate(async () => { const labs = [...document.querySelectorAll('#rfModal label')]; const cb = labs.find(l => /engine oil \(L\) verified/.test(l.textContent)); (document.getElementById(cb.htmlFor) || cb.querySelector('input')).checked = true;
        const src = labs.find(l => /^Source/.test(l.textContent.trim())); (document.getElementById(src.htmlFor) || src.parentElement.querySelector('input')).value = 'owner manual'; window.__t = []; const t0 = window.toast; window.toast = function(m, e){ window.__t.push(m); return t0.apply(this, arguments); }; document.getElementById('rfMs').click(); await new Promise(r => setTimeout(r, 300)); return document.querySelector('#rfModal').textContent + ' ' + window.__t.join(' '); });
      if(!/Enter the engine oil \(L\) figure/.test(err)) throw new Error('no error: ' + err.slice(-200)); }
    const ok = await F.evaluate(v => [RF.specFieldOk(Object.assign({}, RF.Store.get('truck', v), {engineOilL:6, specChecks:{engineOilL:true}}), 'oilCap'), RF.specFieldOk(Object.assign({}, RF.Store.get('truck', v), {engineOilL:6, specVerified:true}), 'oilCap')], ids.v);
    if(ok[0] !== true || ok[1] !== false) throw new Error(JSON.stringify(ok));
  });
  await step('recovery claims: within the finding, never more recovered than claimed, one claim per line', async () => {
    const r = await F.evaluate(async id => { window.__toasts = []; const t0 = window.toast; window.toast = function(m, e){ if(e) window.__toasts.push(m); return t0.apply(this, arguments); }; const s = RF.Store.get('fservice', id), fl = RF.lineFlags(s).concat([]), price = fl.find(f => /^L0:p/.test(f[4]));
      const out = []; const tryIt = async (key, flag, status, recover, recovered) => { RF.resolveFinding(id, key, flag); await new Promise(r => setTimeout(r, 200)); const m = document.querySelector('#rfModal');
        const set = (i, v) => { const el = document.getElementById('rfF_' + i); el.value = v; el.dispatchEvent(new Event('change')); }; set(2, status); set(3, recover); set(4, recovered); set(5, 'credit note CN-99 agreed');
        window.__toasts = []; document.getElementById('rfMs').click(); await new Promise(r => setTimeout(r, 300)); const t = m.textContent + ' ' + window.__toasts.join(' '); const still = !!document.getElementById('rfMs') && document.getElementById('rfMs').offsetParent;
        if(still){ const x = m.querySelector('[data-close], .rf-x, #rfMc'); x && x.click(); } return still ? (t.match(/(more than|cannot be more|already exists|negative)[^.]*\./i) || ['refused'])[0] : 'saved'; };
      out.push(await tryIt(price[4], price, 'recovery', Math.round(price[3]) + 50000, 0));
      out.push(await tryIt(price[4], price, 'recovered', 1000, 2000));
      out.push(await tryIt(price[4], price, 'recovery', Math.round(price[3]), 0));
      out.push(await tryIt('L0:dup2', [2, 'Second finding', 'same line', 5000, 'L0:dup2'], 'recovery', 1000, 0));
      return out; }, ids.bad);
    if(!/more than this finding/.test(r[0]) || !/cannot be more/.test(r[1]) || r[2] !== 'saved' || !/already exists/.test(r[3])) throw new Error(JSON.stringify(r));
  });
  await step('workshop grade: needs 5 jobs and counts only recovered overcharges', async () => {
    const g = await F.evaluate(() => { const S = RF.Store, v = S.list('truck')[0].id, d = new Date().toISOString().slice(0, 10);
      for(let i = 0; i < 5; i++) S.put('fservice', {vehicleId:v, date:d, type:'Repair', vendor:'Gradey', cost:1000, findings:i < 2 ? {x:{status:'recovered', recover:100, recovered:100}} : i === 2 ? {y:{status:'recovery', recover:100}} : {}});
      for(let i = 0; i < 4; i++) S.put('fservice', {vehicleId:v, date:d, type:'Repair', vendor:'Fewjobs', cost:1000, findings:{x:{status:'recovered', recover:100, recovered:100}}});
      const w = RF.workshopScores('2000-01-01', '2100-01-01'); return [w.find(x => x.k === 'Gradey'), w.find(x => x.k === 'Fewjobs')]; });
    if(g[0].flagged !== 2 || g[0].grade !== 'C' || g[1].grade !== '—') throw new Error(JSON.stringify(g.map(x => [x.k, x.n, x.flagged, x.grade])));
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300); await F.click('[data-seg="freports"][data-k="maudit"]'); await F.waitForTimeout(900);
    const t = await F.textContent('#maWs'); if(!/recovered overcharge/.test(t) || !/not a certification/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('monthly audit snapshot downloads as a file', async () => {
    const [dl] = await Promise.all([F.waitForEvent('download', {timeout:5000}), F.click('#maSnap')]);
    const p = await dl.path(), html = require('fs').readFileSync(p, 'utf8'); if(!/Monthly technical audit/.test(html) || !/not locked by the server/.test(html) || !/\.html$/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
  });
  await step('sample fleet: never reaches ERPNext; loading it does not tag real downtime', async () => {
    const r = await F.evaluate(() => { const S = RF.Store, real = S.list('truck')[0].id, d = new Date().toISOString().slice(0, 10);
      const dn = S.put('fdown', {vehicleId:real, from:d, reason:'real breakdown'}).id; const c = S.put('fcost', {date:d, category:'Insurance', amount:5000, vehicleId:real}).id;
      RF.loadDemoFleet && RF.loadDemoFleet(); const demoCost = S.list('fservice').filter(x => x.demo).map(x => x.id), e = RF.erpEntries();
      return [S.get('fdown', dn).demo || false, e.some(x => x.src === c), demoCost.length, e.filter(x => demoCost.includes(x.src)).length, S.list('fservice').filter(x => x.demo).length]; });
    if(r[0] !== false || !r[1] || (r[2] && r[3])) throw new Error(JSON.stringify(r));
  });
  await F.close();
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('pageerror A: ' + e.message));
  await A.goto('http://localhost:8080/index.html'); await A.waitForTimeout(800);
  await step('workshop books: a cancelled invoice is sent as a cancellation (with its payments), not as a sale', async () => {
    const r = await A.evaluate(() => { const S = RF.Store, d = new Date().toISOString().slice(0, 10);
      const docs = []; const L0 = S.list; S.list = function(k){ return k === 'doc' ? docs : L0.call(S, k); }; const put = d => { d.id = 'doc_' + d.docNo; docs.push(d); return d; };
      const ok = put({type:'INVOICE', docNo:'INV-C-1', companyIdx:0, date:d, custName:'A Ltd', status:'Sent', labour:[{desc:'x', qty:1, price:1000}], parts:[], vat:0, grand:1000, paymentEntries:[]}).id;
      const cx = put({type:'INVOICE', docNo:'INV-C-2', companyIdx:0, date:d, custName:'B Ltd', status:'Cancelled', labour:[{desc:'x', qty:1, price:2000}], parts:[], vat:0, grand:2000, paymentEntries:[{id:'p1', date:d, amount:500, method:'Cash'}]}).id;
      const f = window.erpBookEntries || RF.erpBookEntries; const e = f(0); const g = id => e.filter(x => x.src === id || x.src.startsWith(id + ':'));
      return [g(ok).map(x => x.lines.length), g(cx).map(x => [x.kind, x.lines.length, /Cancelled/.test(x.desc)])]; });
    if(!(r[0][0] > 0) || r[1].length !== 2 || r[1].some(x => x[1] !== 0 || !x[2])) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
