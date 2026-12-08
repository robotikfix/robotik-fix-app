// v10.4 inventory & procurement: warehouses, transfers, requisitions, requests for quotation, stock entries for ERPNext, stock check
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const DB = 'http://localhost:54321', BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('pageerror: ' + e.message)); A.on('dialog', d => d.accept());
  A.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await A.goto(BASE + '/index.html'); await A.waitForTimeout(700);
  const click = async s => { await A.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s); await A.waitForTimeout(250); };
  await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await click('#tabSyncBtn'); await A.fill('#rfCfgUrl', DB); await A.fill('#rfCfgKey', 'x'.repeat(40)); await click('#rfConnectTeam'); await A.waitForTimeout(500);
  await click('#rfLoginToggle'); await A.fill('#rfLoginName', 'Abiodun'); await A.fill('#rfLoginEmail', 'boss@robotikfix.com'); await A.fill('#rfLoginPw', 'secret123'); await click('#rfLoginGo'); await A.waitForTimeout(900);
  const ids = await A.evaluate(() => { const S = RF.Store;
    const a = S.put('item', {name:'Brake pads', partNo:'BP-01', cat:'Parts', openingQty:10, costPrice:7000, price:12000, reorderLevel:2, supplier:'Coscharis Parts', supplierPhone:'08030000001'}).id;
    const b = S.put('item', {name:'Oil filter', cat:'Parts', openingQty:1, costPrice:3000, reorderLevel:3, reorderQty:10, supplier:'Elizade Parts'}).id; return {a, b}; });
  const stock = () => A.evaluate(id => RF.whStock().get(id) || {}, ids.a);
  await step('Stock tab shows Warehouses, Requisitions and Quotations', async () => {
    await A.evaluate(() => window.showTab('stock')); await A.waitForTimeout(400);
    for(const k of ['wh', 'preq', 'rfq']) if(!(await A.$(`[data-seg="stock"][data-k="${k}"]`))) throw new Error('missing seg ' + k);
    await click('[data-seg="stock"][data-k="wh"]'); await A.waitForTimeout(300); if(!/WAREHOUSES/.test(await A.textContent('#view-stock'))) throw new Error('no warehouses view');
  });
  await step('add a warehouse; transfer stock; over-transfer refused', async () => {
    await click('#whAdd'); await A.fill('#rfF_0', 'Ikeja branch'); await click('#rfMs'); await A.waitForTimeout(300);
    const W = await A.evaluate(() => RF.whList()); if(W.length !== 2) throw new Error(JSON.stringify(W));
    await click('#whX'); await A.fill('#rfF_0', 'Brake pads'); await A.fill('#rfF_1', '40'); await A.selectOption('#rfF_4', W[1].id); await click('#rfMs'); await A.waitForTimeout(300);
    if((await A.evaluate(() => document.getElementById('rfModal').classList.contains('on'))) !== true) throw new Error('over-transfer accepted');
    await A.fill('#rfF_1', '4'); await click('#rfMs'); await A.waitForTimeout(300);
    const s = await stock(); if(s.main !== 6 || s[W[1].id] !== 4) throw new Error(JSON.stringify(s));
    ids.wh = W[1].id;
  });
  await step('count in one warehouse records the difference there', async () => {
    await A.evaluate(id => RF.Store.put('stockmove', {itemId:id, qty:0, type:'adjust', note:'zero test'}), ids.a);   // harmless zero move
    await A.evaluate(([id, wh]) => { const S = RF.whStock().get(id) || {}; RF.Store.put('stockmove', {itemId:id, qty:3 - (S[wh] || 0), type:'adjust', wh, date:new Date().toISOString().slice(0, 10), ref:'Stock count', note:'Monthly count'}); }, [ids.a, ids.wh]);
    const s = await stock(); if(s[ids.wh] !== 3 || s.main !== 6) throw new Error(JSON.stringify(s));
  });
  await step('requisition from low stock → approve → order from usual supplier', async () => {
    await click('[data-seg="stock"][data-k="preq"]'); await click('#pqLow'); await A.waitForTimeout(200);
    await A.fill('#rfF_0', 'Low stock — weekly'); await click('#rfMs'); await A.waitForTimeout(300);
    const r = await A.evaluate(() => RF.Store.list('preq')[0]); if(!r || r.status !== 'submitted' || !r.lines.some(l => l.name === 'Oil filter' && l.qty === 10)) throw new Error(JSON.stringify(r));
    await A.evaluate(id => RF.preqModal(id), r.id); await click('#pqOk'); await A.waitForTimeout(150); await click('#ptOk'); await A.waitForTimeout(300);
    if((await A.evaluate(id => RF.Store.get('preq', id).status, r.id)) !== 'approved') throw new Error('not approved');
    await A.evaluate(id => RF.preqModal(id), r.id); await click('#pqPo'); await A.waitForTimeout(600);
    const x = await A.evaluate(id => [RF.Store.get('preq', id), RF.Store.list('po')], r.id);
    if(x[0].status !== 'ordered' || !x[1].some(p => p.supplier === 'Elizade Parts' && p.lines.some(l => l.name === 'Oil filter'))) throw new Error(JSON.stringify(x).slice(0, 300));
  });
  await step('request for quotation: needs two suppliers; prices compared; cheapest per line → purchase orders', async () => {
    const q = await A.evaluate(() => { const S = RF.Store; return S.put('rfq', {no:'RFQ-TEST1', date:'2026-12-07', status:'open', lines:[{itemId:'', name:'Brake pads', qty:4}, {itemId:'', name:'Oil filter', qty:10}],
      suppliers:[{name:'Coscharis Parts', phone:'0803'}, {name:'Elizade Parts', phone:'0805'}, {name:'Ladipo Market', phone:'0807'}], quotes:{}}).id; });
    await A.evaluate(() => RF.editRfq()); await A.waitForTimeout(200);
    const p = await A.$$('#pqWrap [data-pqn]'); await p[0].fill('Brake pads'); await A.fill('[data-rsn="0"]', 'Only one'); await A.fill('[data-rsn="1"]', ''); await A.fill('[data-rsn="2"]', ''); await click('#rfMs');
    if(await A.evaluate(() => RF.Store.list('rfq').length) !== 1) throw new Error('saved with one supplier');
    await A.evaluate(() => { const m = document.getElementById('rfModal'); m.classList.remove('on'); });
    await A.evaluate(id => RF.rfqModal(id), q); await click('[data-rqp="0"]'); await A.fill('#rfF_0', '7800'); await A.fill('#rfF_1', '3100'); await A.fill('#rfF_2', '3'); await click('#rfMs'); await A.waitForTimeout(250);
    await click('[data-rqp="1"]'); await A.fill('#rfF_0', '8200'); await A.fill('#rfF_1', '2700'); await A.fill('#rfF_2', '1'); await click('#rfMs'); await A.waitForTimeout(250);
    const t = await A.textContent('#rfModal'); if(!/Cheapest complete quote: Elizade Parts/.test(t)) throw new Error(JSON.stringify(await A.evaluate(id => RF.Store.get('rfq', id).quotes, q)) + ' ' + t.replace(/\s+/g, ' ').slice(0, 400));
    const before = await A.evaluate(() => RF.Store.list('po').length);
    await click('#rqBest'); await A.waitForTimeout(800);
    const r = await A.evaluate(id => [RF.Store.get('rfq', id), RF.Store.list('po')], q);
    if(r[0].status !== 'awarded' || r[1].length !== before + 2) throw new Error(JSON.stringify(r[0]).slice(0, 300));
    const cos = r[1].find(p => p.supplier === 'Coscharis Parts' && p.notes.includes('RFQ-TEST1')), eli = r[1].find(p => p.supplier === 'Elizade Parts' && p.notes.includes('RFQ-TEST1'));
    if(!cos || cos.lines[0].cost !== 7800 || !eli || eli.lines[0].cost !== 2700) throw new Error(JSON.stringify([cos, eli]));
  });
  await step('ERPNext: stock switched on → stock entries for movements, transfer, opening; costs kept', async () => {
    await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(600);
    await click('[data-eben="erpnext"]'); await A.waitForTimeout(700); await A.fill('#ebUrl', 'https://robotikfix.frappe.cloud'); await A.fill('#ebKey', 'k'); await A.fill('#ebSec', 's'); await click('#ebGo'); await A.waitForTimeout(1200);
    await click('#ebAuto'); await click('#ebSave'); await A.waitForTimeout(700);
    await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(600); await click('#erpMxPull'); await A.waitForTimeout(400);
    await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(900);
    if(!(await A.$('#erpStkOn'))) throw new Error('no stock settings');
    await A.evaluate(wh => { const q = s => document.querySelector(s); q('#erpStk').open = true; q('#erpStkOn').checked = true; q('[data-erpwh="main"]').value = 'Stores - RFX'; q(`[data-erpwh="${wh}"]`).value = 'Ikeja - RFX';
      const acc = [...q('[data-erpsa="stock_in"]').options].map(o => o.value).filter(Boolean); ['stock_in', 'stock_out', 'stock_adj', 'stock_open'].forEach(k => q(`[data-erpsa="${k}"]`).value = acc[0]); }, ids.wh);
    await click('#ebSave'); await A.waitForTimeout(700);
    const m = (await (await fetch(DB + '/__wserp')).json()).books[0].map; if(m.stock !== 'on' || m.wh.main !== 'Stores - RFX' || m.wh_default !== 'Stores - RFX' || !m.stock_in) throw new Error(JSON.stringify(m).slice(0, 300));
    await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(800);
    const E = await A.evaluate(() => RF.erpBookEntries(0, '2026-01-01').filter(e => e.doc && e.doc.doctype === 'Stock Entry'));
    const x = E.find(e => e.kind === 'stockxfer'), o = E.find(e => e.src === 'open:' + 'x' || e.kind === 'stockopen' && /Brake/.test(e.desc)), cnt = E.find(e => e.kind === 'stockmove' && /Stock count/.test(e.desc));
    if(!x || x.doc.items[0].from !== 'main' || x.doc.items[0].to !== ids.wh || x.doc.items[0].qty !== 4) throw new Error('transfer ' + JSON.stringify(x));
    if(!o || o.doc.items[0].qty !== 10 || o.doc.items[0].rate !== 7000 || o.doc.diff !== 'stock_open' || o.doc.items[0].code !== 'BP-01') throw new Error('opening ' + JSON.stringify(o));
    if(!cnt || cnt.doc.purpose !== 'Material Issue' || cnt.doc.items[0].from !== ids.wh) throw new Error('count ' + JSON.stringify(cnt));
    if(E.some(e => /^sm_x_/.test(e.src))) throw new Error('transfer halves posted separately');
  });
  await step('stock check: ERPNext figures compared and copied into the app (not posted back)', async () => {
    await fetch(DB + '/__wsbins', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({bins:[{item_code:'BP-01', warehouse:'Stores - RFX', actual_qty:5}, {item_code:'BP-01', warehouse:'Ikeja - RFX', actual_qty:3}]})});
    await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(600); await click('#erpMxPull'); await A.waitForTimeout(400);
    await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(900);
    await A.evaluate(() => { const d = document.querySelector('#erpSc'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(700);
    const t = await A.textContent('#erpScB'); if(!/1<\/b> difference|1 difference/.test(t.replace(/\s+/g, ' ')) && !/difference/.test(t)) throw new Error(t.slice(0, 300));
    await click('#erpScFix'); await A.waitForTimeout(400); const s = await stock(); if(s.main !== 5 || s[ids.wh] !== 3) throw new Error(JSON.stringify(s));
    const E = await A.evaluate(() => RF.erpBookEntries(0, '2026-01-01').filter(e => /Matched to ERPNext/.test(e.desc))); if(E.length) throw new Error('sync count would be posted back');
  });
  await ctx.close();
  // Fleet Manager: request quotes for a purchase request; award fills supplier and prices; parts received/used become stock entries
  const ctx2 = await browser.newContext({viewport:{width:390, height:844}}); const F = await ctx2.newPage(); F.on('pageerror', e => errors.push('fleet pageerror: ' + e.message));
  await F.goto(BASE + '/fleet/'); await F.waitForTimeout(2500); await F.waitForFunction(() => window.RF && RF.Store); await F.waitForTimeout(1500); await F.waitForFunction(() => window.RF && RF.Store); await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); window.askConfirm = () => Promise.resolve(true); });
  await step('fleet: quotes for a purchase request; award updates it', async () => {
    const r = await F.evaluate(async () => { const S = RF.Store, p = S.put('fpart', {name:'Oil filter Hilux', partNo:'OF-HX', qty:1, min:4, unitCost:3500}).id;
      const po = S.put('fpo', {no:'PO-260001', status:'requested', items:[{partId:p, name:'Oil filter Hilux', qty:6, unitCost:3500}], total:21000});
      const q = S.put('rfq', {no:'RFQ-F1', date:'2026-12-07', status:'open', fpoId:po.id, lines:[{itemId:p, name:'Oil filter Hilux', qty:6, cost:3500}], suppliers:[{name:'Robotik Fix'}, {name:'Ladipo'}],
        quotes:{'Robotik Fix':{prices:[3300]}, 'Ladipo':{prices:[3600]}}});
      RF.rfqModal(q.id); return {po:po.id, q:q.id}; });
    await F.waitForTimeout(200); await F.evaluate(() => document.querySelector('#rqBest').click()); await F.waitForTimeout(600);
    const [x, n] = await F.evaluate(id => [RF.Store.get('fpo', id), RF.Store.list('fpo').length], r.po); if(x.supplier !== 'Robotik Fix' || x.items[0].unitCost !== 3300 || x.total !== 19800 || n !== 1) throw new Error(JSON.stringify(x));
  });
  await step('fleet: received parts and parts used become stock entries when stock is on', async () => {
    const E = await F.evaluate(() => { const S = RF.Store, po = S.list('fpo')[0], d = new Date().toISOString();
      S.put('fpo', Object.assign({}, po, {status:'received', receivedAt:d})); S.put('fpartuse', {partId:po.items[0].partId, name:'Oil filter Hilux', qty:2, date:d.slice(0, 10)});
      return RF.erpFleetStockEntries('2026-01-01'); });
    const rc = E.find(e => e.kind === 'fpo'), us = E.find(e => e.kind === 'fpartuse');
    if(!rc || rc.doc.purpose !== 'Material Receipt' || rc.doc.items[0].rate !== 3300 || rc.doc.items[0].code !== 'OF-HX') throw new Error(JSON.stringify(rc));
    if(!us || us.doc.purpose !== 'Material Issue' || us.doc.items[0].qty !== 2) throw new Error(JSON.stringify(us));
  });
  await browser.close();
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
