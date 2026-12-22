// v5.1 features: conflicts kept & resolved, own edits never conflict, reception + QC sign-off, approval revisions,
// disc safety, tyre flags, stock reservations, financial summary, partner pickup/collection, safety warnings, VIN, consent
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const mk = async tag => { const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    p.on('dialog', d => d.accept()); await p.goto(APP); await p.waitForTimeout(600); return p; };
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };
  const signUp = async (p, name, email) => { await click(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(800); };
  const A = await mk('ADMIN'), C = await mk('CASHIER');
  await signUp(A, 'Abiodun', 'boss@rf.com'); await signUp(C, 'Bola', 'bola@rf.com');
  mock.staff.forEach(s => { if(s.email === 'bola@rf.com'){ s.active = true; s.role = 'cashier'; } });
  await C.evaluate(() => RF.Cloud.loadMe()); await C.reload(); await C.waitForTimeout(1200);
  for(const p of [A, C]) await p.evaluate(() => { RF.Cloud.stopPolling(); window.askConfirm = () => Promise.resolve(true); });

  await step('own quick successive edits never conflict (revision follows the save)', async () => {
    await A.evaluate(async () => { const it = RF.Store.put('item', {id:'it1', name:'Brake pads Corolla', costPrice:9000, sellPrice:15000, openingQty:5, reorderLevel:1}); await RF.Cloud.flush();
      RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'it1'), {sellPrice:16000})); await RF.Cloud.flush();
      RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'it1'), {sellPrice:17000})); await RF.Cloud.flush(); });
    const r = mock.records.get('it1'); if(r.rev !== 3 || r.data.sellPrice !== 17000 || mock.conflicts.length) throw new Error(JSON.stringify({rev:r.rev, sp:r.data.sellPrice, c:mock.conflicts.length}));
  });
  await step('stale edit is NOT applied; both versions kept as a conflict', async () => {
    await C.evaluate(() => RF.Cloud.sync()); await C.waitForTimeout(300);
    await A.evaluate(async () => { RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'it1'), {sellPrice:18000})); await RF.Cloud.flush(); });
    await C.evaluate(async () => { RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'it1'), {name:'Brake pads Corolla (genuine)'})); await RF.Cloud.flush(); });
    const r = mock.records.get('it1'); if(r.data.name !== 'Brake pads Corolla' || r.data.sellPrice !== 18000) throw new Error('server overwritten ' + JSON.stringify(r.data));
    if(mock.conflicts.length !== 1 || mock.conflicts[0].incoming_data.name !== 'Brake pads Corolla (genuine)') throw new Error('conflict not stored');
    const local = await C.evaluate(() => RF.Store.get('item', 'it1').name); if(local !== 'Brake pads Corolla') throw new Error('cashier screen shows refused version: ' + local);
  });
  await step('cashier merges field by field in Change Log & Sync → Conflicts', async () => {
    await C.evaluate(() => { showTab('system'); }); await C.waitForTimeout(300); await click(C, '[data-seg=system][data-k=conflicts]'); await C.waitForTimeout(600);
    const t = await C.textContent('#view-system'); if(!t.includes('Brake pads Corolla (genuine)') || !t.includes('Bola')) throw new Error(t.slice(0, 300));
    await C.selectOption('[data-fk=name]', 'i'); await click(C, '[data-cfk=merged]'); await C.waitForTimeout(800);
    const r = mock.records.get('it1'); if(r.data.name !== 'Brake pads Corolla (genuine)' || r.data.sellPrice !== 18000 || mock.conflicts[0].status !== 'merged') throw new Error(JSON.stringify(r.data) + mock.conflicts[0].status);
  });
  await step('job card: reception required, owner + QC sign-off before ready', async () => {
    await A.evaluate(() => showTab('doc')); await A.evaluate(() => newDocument()); await A.waitForTimeout(300);
    await A.selectOption('#docType', 'JOB CARD'); await A.dispatchEvent('#docType', 'change');
    await A.fill('#custName', 'Mr Ade'); await A.fill('#vehReg', 'KJA 1 AA'); await A.fill('#vehKm', '84000'); await A.selectOption('#jcFuel', {index:2}); await A.fill('#jcComplaint', 'Noise'); await A.fill('#jcTech', 'Tunde');
    await click(A, '.bottombar .btn-save'); await A.waitForTimeout(300); for(const cb of await A.$$('.rcp')) await cb.check(); await click(A, '#rcpOk'); await A.waitForTimeout(1500);
    const id = await A.evaluate(() => document.getElementById('docNo').dataset.savedId); if(!id) throw new Error('not saved');
    await A.waitForSelector('#rfJobTrack [data-stg="Ready for pickup"]'); await click(A, '#rfJobTrack [data-stg="Ready for pickup"]'); await A.waitForTimeout(300);
    if(!(await A.isVisible('#qcOk'))) throw new Error('no QC modal');
    await click(A, '#qcOk'); if(!(await A.isVisible('#qcOk'))) throw new Error('QC accepted without ticks');
    for(const cb of await A.$$('.qcc')) await cb.check(); await click(A, '#qcOk'); await A.waitForTimeout(500); // 10.8: signed off as the signed-in person (no typed name)
    const t = await A.evaluate(id => RF.Store.get('jobtrack', 'jt_' + id), id); if(!t || t.stage !== 'Ready for pickup' || !t.qc || !t.qc.passed || !t.qc.by) throw new Error(JSON.stringify(t));
    const ex = await A.textContent('#rfJtExtra'); if(!ex.includes('Reception checklist') || !ex.includes('QC passed')) throw new Error(ex);
  });
  await step('approved quotation reserves stock; approval tied to the priced revision', async () => {
    await A.evaluate(() => showTab('doc')); await A.evaluate(() => newDocument()); await A.waitForTimeout(300);
    await A.selectOption('#docType', 'QUOTATION'); await A.dispatchEvent('#docType', 'change'); await A.fill('#custName', 'Mrs Bisi'); await A.fill('#vehReg', 'LSD 2');
    const l = A.locator('#labourTable .desc-input').first(); await l.fill('Engine diagnosis'); await l.dispatchEvent('change'); await A.locator('#labourTable .price').first().fill('15000'); await A.locator('#labourTable .price').first().dispatchEvent('input');
    const d = A.locator('#partsTable .desc-input').first(); await d.fill('Brake pads Corolla (genuine)'); await d.dispatchEvent('change'); await A.locator('#partsTable .qty').first().fill('2'); await A.locator('#partsTable .qty').first().dispatchEvent('input');
    await click(A, '.bottombar .btn-save'); await A.waitForTimeout(1500);
    await A.waitForSelector('#jtAppr'); await A.selectOption('#jtAppr', 'Approved'); await A.dispatchEvent('#jtAppr', 'change'); await A.waitForTimeout(400);
    const id = await A.evaluate(() => document.getElementById('docNo').dataset.savedId);
    let t = await A.evaluate(id => RF.Store.get('jobtrack', 'jt_' + id), id); if(t.approval !== 'Approved' || !t.approvedHash) throw new Error(JSON.stringify(t));
    const r = await A.evaluate(id => { const d = RF.Store.get('doc', id); return {r:RF.reservedMap().get('it1'), parts:d.parts, type:d.type, date:d.date, status:d.status, item:RF.Store.list('item').map(i => i.name)}; }, id); if(r.r !== 2) throw new Error('approved quotation should reserve 2: ' + JSON.stringify(r));
    await A.evaluate(() => showTab('stock')); await A.waitForTimeout(400); const st = await A.textContent('#view-stock'); if(!st.includes('2 reserved') || !st.includes('3 free')) throw new Error(st.slice(0, 300));
    await A.evaluate(() => showTab('doc')); await A.waitForTimeout(400);
    await A.locator('#labourTable .price').first().fill('25000'); await A.locator('#labourTable .price').first().dispatchEvent('input'); await click(A, '.bottombar .btn-save'); await A.waitForTimeout(1500);
    t = await A.evaluate(id => RF.Store.get('jobtrack', 'jt_' + id), id); if(t.approval !== 'Pending') throw new Error('still approved after price change');
  });
  await step('disc safety: unsafe discs rejected automatically', async () => {
    const v = await A.evaluate(() => [RF.discVerdict({before:'22', after:'20.6', min:'21', result:'Resurfaced — OK'}).result, RF.discVerdict({before:'20.5', min:'21'}).result, RF.discVerdict({before:'24', after:'23', min:'21', runAfter:'0.09'}).result, RF.discVerdict({before:'24', after:'23', min:'21', runAfter:'0.03', result:'Resurfaced — OK'}).result]);
    if(v.join('|') !== 'Below minimum — replace|Below minimum — replace|Runout too high — re-machine or replace|Resurfaced — OK') throw new Error(v.join('|'));
    await A.evaluate(() => showTab('quick')); await A.waitForTimeout(400); await click(A, '[data-qnew=brake]'); await A.waitForTimeout(500);
    await A.fill('#qDiscs .db', '22'); await A.fill('#qDiscs .dm', '21'); await A.fill('#qDiscs .da', '20.4'); await A.waitForTimeout(200);
    const sel = await A.inputValue('#qDiscs .dr'), warn = await A.isVisible('#qDiscs .dwarn'); if(!/Below minimum/.test(sel) || !warn) throw new Error(sel + ' ' + warn);
    await A.selectOption('#qDiscs .dr', 'Resurfaced — OK'); await A.waitForTimeout(200); if(!/Below minimum/.test(await A.inputValue('#qDiscs .dr'))) throw new Error('could pick OK for unsafe disc');
  });
  await step('tyre readings: tread and DOT age warnings', async () => {
    const f = await A.evaluate(() => RF.tyreFlags({tread:'1.2', dot:'0118'}).join(' / ')); if(!/legal minimum/.test(f) || !/years old/.test(f)) throw new Error(f);
    await A.evaluate(() => showTab('quick')); await A.waitForTimeout(400); if(await A.isVisible('#qBack')) await click(A, '#qBack'); await A.evaluate(() => { const b = document.querySelector('[data-qnew=tyre]'); if(!b){ const x = [...document.querySelectorAll('button')].find(e => /templates|new quick|back/i.test(e.textContent)); if(x) x.click(); } }); await A.waitForTimeout(300); await click(A, '[data-qnew=tyre]'); await A.waitForTimeout(500); await A.fill('#qTyreLog tr[data-tp=LF] .tt', '1.4'); await A.waitForTimeout(200);
    const t = await A.textContent('#qTyreFlags'); if(!t.includes('LF') || !t.includes('legal minimum')) throw new Error(t);
  });
  await step('financial summary: revenue, direct costs, margin, cash, receivables', async () => {
    await A.evaluate(() => { showTab('money'); }); await A.waitForTimeout(300); await click(A, '[data-seg=money][data-k=fin]'); await A.waitForTimeout(500);
    const t = await A.textContent('#rfFin'); for(const w of ['Revenue (ex VAT)', 'Direct job costs', 'Gross margin', 'Cash collected', 'Owed to us', 'Over 90 days']) if(!t.includes(w)) throw new Error('missing ' + w);
  });
  await step('partner order: pickup scheduled, collection recorded with evidence', async () => {
    await fetch(DB + '/rest/v1/rf_partner_orders', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({garage:'Mega Garage', code:'RF-TESTCODE', data:{service:'brake', qty:2, ref:'PX1', contactPhone:'08031234567', contact:'Mr Sunday'}})});
    await A.evaluate(() => { window.open = () => ({}); showTab('partners'); }); await A.waitForTimeout(900);
    await click(A, '[data-pup]'); await A.fill('#puN', 'Driver Sunday'); await click(A, '#puOk'); await A.waitForTimeout(800);
    const o = mock.porders[0]; if(!o.pickup_at || o.pickup_note !== 'Driver Sunday' || o.status !== 'accepted') throw new Error(JSON.stringify(o));
    await click(A, '[data-pce]'); await A.fill('#ceBy', 'Musa'); await click(A, '#ceOk'); await A.waitForTimeout(800);
    if(mock.porders[0].status !== 'picked up' || mock.porders[0].collected_from !== 'Musa') throw new Error('collection not saved');
    const t = await A.textContent('#view-partners'); if(!t.includes(o.track_no) || !t.includes('collected from Musa')) throw new Error(t.slice(0, 300));
    const tr = await (await fetch(DB + '/rest/v1/rpc/rf_partner_track', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({p_code:'rf-testcode'})})).json();
    if(tr.orders[0].collected_from !== 'Musa' || tr.orders[0].evidence !== false) throw new Error(JSON.stringify(tr));
  });
  await step('safety warnings, VIN decoding, reminder consent', async () => {
    const s = await A.evaluate(() => RF.safetyFor('P0A80 replace hybrid battery').join(' ')); if(!/High voltage/.test(s)) throw new Error(s);
    const v = await A.evaluate(() => RF.decodeVin('JTDBR32E720123456')); if(v.make !== 'Toyota' || v.year !== '2002' || v.engineChar !== 'E') throw new Error(JSON.stringify(v));
    await A.evaluate(() => { showTab('tech'); }); await A.waitForTimeout(300);
    const html = await A.evaluate(async () => { const r = await (window.RF_answerFree || (() => null))('x'); return r; });
    await A.evaluate(() => { RF.setConsent('0803 111 2222', 'opted-out'); }); const c = await A.evaluate(() => RF.consentOf('08031112222')); if(c !== 'opted-out') throw new Error(c);
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
