// v10.3 ERPNext: invoice details on entries (Sales Invoice / Payment Entry / Purchase Invoice / freight / subscriptions), posting style, records both ways
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('pageerror: ' + e.message)); A.on('dialog', d => d.accept());
  A.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await A.goto('http://localhost:8080/index.html'); await A.waitForTimeout(700);
  const click = async s => { await A.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s); await A.waitForTimeout(250); };
  const get = async () => (await fetch(DB + '/__wserp')).json();
  await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await click('#tabSyncBtn'); await A.fill('#rfCfgUrl', DB); await A.fill('#rfCfgKey', 'x'.repeat(40)); await click('#rfConnectTeam'); await A.waitForTimeout(500);
  await click('#rfLoginToggle'); await A.fill('#rfLoginName', 'Abiodun'); await A.fill('#rfLoginEmail', 'boss@robotikfix.com'); await A.fill('#rfLoginPw', 'secret123'); await click('#rfLoginGo'); await A.waitForTimeout(900);
  const d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const ids = await A.evaluate(([d1, d2]) => { const S = RF.Store;
    const a = S.put('doc', {type:'INVOICE', docNo:'INV-V-001', companyIdx:0, date:d1, custName:'Dangote Logistics Ltd', status:'Sent', dueDate:d2,
      labour:[{desc:'Wheel alignment', qty:1, price:15000}, {desc:'Balancing', qty:4, price:2500}], parts:[{desc:'Brake pads', qty:2, price:7500}], vat:3000, grand:43000, paymentEntries:[{id:'p1', date:d2, amount:20000, method:'Cash'}]}).id;
    // a discounted invoice: 10% off 30,000 → 27,000 + VAT 2,025
    const b = S.put('doc', {type:'INVOICE', docNo:'INV-V-002', companyIdx:0, date:d1, custName:'Walk-in', status:'Sent', labour:[{desc:'Diagnosis', qty:3, price:3333.33}], parts:[{desc:'Spark plug', qty:4, price:5000}], vat:2025, grand:29025, paymentEntries:[]}).id;
    S.put('sale', {type:'INVOICE', no:'PS-001', companyIdx:0, date:d1, cust:{name:'Ade', org:'Ade Motors'}, items:[{desc:'Oil filter', partNo:'OF-1', qty:3, price:4500}], discountPct:10, vat:false, payments:[]});
    S.put('subinv', {date:d2, amount:45000, currency:'NGN', plan:'Pro', code:'RF-ACME01', org:'Acme Haulage', until:'2027-01-07', period:'monthly'});
    return {a, b}; }, [d(4), d(2)]);
  await step('invoice entry carries Sales Invoice items that add up exactly, with VAT and due date', async () => {
    const E = await A.evaluate(() => RF.erpBookEntries(0)), inv = E.find(e => e.ref === 'INV-V-001');
    const it = inv.doc.items, sum = it.reduce((t, i) => t + Math.round(i.qty * i.rate * 100) / 100, 0), net = inv.lines.filter(l => l.cr && l.role !== 'vat').reduce((t, l) => t + l.cr, 0);
    if(inv.doc.doctype !== 'Sales Invoice' || it.length !== 3 || Math.abs(sum - net) > 0.001) throw new Error(JSON.stringify(inv.doc) + ' net ' + net);
    if(!it.some(i => i.code === 'Balancing' && i.qty === 4 && i.kind === 'service') || !it.some(i => i.code === 'Brake pads' && i.kind === 'part')) throw new Error(JSON.stringify(it));
    if(inv.doc.taxes[0].amount !== 3000 || !inv.doc.due_date) throw new Error(JSON.stringify(inv.doc.taxes));
    const inv2 = E.find(e => e.ref === 'INV-V-002'), s2 = inv2.doc.items.reduce((t, i) => t + Math.round(i.qty * i.rate * 100) / 100, 0); if(Math.abs(s2 - 27000) > 0.001) throw new Error('discounted ' + s2 + ' ' + JSON.stringify(inv2.doc.items));
  });
  await step('payment carries a Payment Entry against its invoice; parts sale with discount; subscription', async () => {
    const E = await A.evaluate(() => RF.erpBookEntries(0)), pay = E.find(e => e.kind === 'payment'), ps = E.find(e => e.kind === 'sale'), sub = E.find(e => e.kind === 'subscription');
    if(!pay || pay.doc.doctype !== 'Payment Entry' || pay.doc.against !== pay.src.split(':')[0] || !pay.doc.paid_to) throw new Error(JSON.stringify(pay));
    if(!ps || ps.doc.items[0].code !== 'OF-1' || Math.abs(ps.doc.items[0].qty * ps.doc.items[0].rate - 12150) > 0.001) throw new Error(JSON.stringify(ps && ps.doc));
    if(!sub || sub.doc.doctype !== 'Sales Invoice' || sub.party !== 'Acme Haulage' || sub.lines[0].dr !== 45000 || !/Pro/.test(sub.doc.items[0].code)) throw new Error(JSON.stringify(sub));
  });
  await step('invoice details are outside the hash: nothing already posted is re-posted', async () => {
    const h1 = await A.evaluate(() => RF.erpBookEntries(0).find(e => e.ref === 'INV-V-001').hash);
    const h2 = await A.evaluate(id => { const x = RF.Store.get('doc', id); RF.Store.put('doc', Object.assign({}, x, {labour:[{desc:'Wheel alignment (3D)', qty:1, price:15000}, {desc:'Balancing', qty:4, price:2500}]})); return RF.erpBookEntries(0).find(e => e.ref === 'INV-V-001').hash; }, ids.a);
    if(h1 !== h2) throw new Error('hash changed');
  });
  const openErp = async () => { await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(700); };
  await step('connect and switch to “Invoices & payments”; other settings kept', async () => {
    await openErp(); await click('[data-eben="erpnext"]'); await A.waitForTimeout(800);
    await A.fill('#ebUrl', 'https://robotikfix.frappe.cloud'); await A.fill('#ebKey', 'k1'); await A.fill('#ebSec', 'sec-1'); await click('#ebGo'); await A.waitForTimeout(1200);
    await click('#ebAuto'); await click('#ebSave'); await A.waitForTimeout(800);
    if(!(await A.$('#erpDocs'))) throw new Error('no posting style');
    await A.selectOption('#erpDocs', 'invoices'); await click('#ebSave'); await A.waitForTimeout(800);
    const m = (await get()).books[0].map; if(m.docs !== 'invoices' || Object.keys(m.codes || {}).length < 8) throw new Error(JSON.stringify(m).slice(0, 300));
  });
  await step('posting sends the invoice details to the database', async () => {
    await click('#ebPost'); await A.waitForTimeout(1500); const w = await get(), E = w.posts[w.posts.length - 1].entries;
    const inv = E.find(e => e.ref === 'INV-V-001'); if(!inv || !inv.doc || inv.doc.items.length !== 3) throw new Error(JSON.stringify(inv).slice(0, 300));
  });
  await step('read from ERPNext, add the missing customers, parts and services to the app', async () => {
    await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(800);
    await click('#erpMxPull'); await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = false; d.open = true; }); await A.waitForTimeout(300);
    // the app re-reads after a minute; re-open the panel instead of waiting
    await openErp(); await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(900);
    const t = await A.textContent('#erpMxB'); if(!/2 customers/.test(t) || !/In ERPNext but not in the app/.test(t)) throw new Error(t.slice(0, 300));
    await click('#erpMxImp'); await A.waitForTimeout(400);
    const r = await A.evaluate(() => [RF.Store.list('customer').map(c => c.name).sort().join(','), RF.Store.list('item').map(i => i.name).join(','), RF.Store.list('labour').map(l => l.name).join(',')]);
    if(!/Julius Berger/.test(r[0]) || !/Oil filter/.test(r[1]) || !/Engine diagnosis/.test(r[2])) throw new Error(JSON.stringify(r));
  });
  await step('create the app\'s records in ERPNext (only those missing)', async () => {
    await A.evaluate(() => { RF.Store.put('customer', {id:'cus_x', key:'chevron', name:'Chevron Nigeria Ltd', phone:'0803'}); RF.Store.put('labour', {name:'Rim straightening', price:12000}); });
    await openErp(); await A.evaluate(() => { const d = document.querySelector('#erpMx'); d.open = true; d.dispatchEvent(new Event('toggle')); }); await A.waitForTimeout(900);
    await click('#erpMxPush'); await A.waitForTimeout(600); const L = (await get()).pushed || [];
    if(!L.some(x => x.doctype === 'Customer' && x.name === 'Chevron Nigeria Ltd' && x.kind === 'Company') || !L.some(x => x.doctype === 'Item' && x.name === 'Rim straightening' && x.kind === 'service')) throw new Error(JSON.stringify(L).slice(0, 400));
    if(L.some(x => x.name === 'Julius Berger' || x.name === 'Oil filter')) throw new Error('re-sent records ERPNext already has');
  });
  await ctx.close();
  // Fleet Manager: workshop bill → Purchase Invoice; invoiced freight → Sales Invoice
  const ctx2 = await browser.newContext({viewport:{width:390, height:844}});
  const F = await ctx2.newPage(); F.on('pageerror', e => errors.push('fleet pageerror: ' + e.message));
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1200); await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
  await step('fleet: workshop bill and invoiced freight carry invoice details', async () => {
    const r = await F.evaluate(([d1]) => { const S = RF.Store, t = S.put('truck', {plate:'KJA 1 AA', status:'active', dept:'Haulage'}).id;
      S.put('fservice', {vehicleId:t, date:d1, type:'Repair', desc:'Gearbox', vendor:'Robotik Fix', cost:107500, vat:7500, ref:'RFX-9', payStatus:'approved'});
      const c = S.put('lcust', {name:'Dangote Depot', terms:14}).id;
      S.put('lship', {no:'WB-2612001', custId:c, cargo:'Cement', revenue:250000, status:'invoiced', invoiceNo:'FI-77', invoicedAt:d1 + 'T10:00:00Z', stops:[{type:'pickup', place:'Apapa'}, {type:'drop', place:'Ibadan'}]});
      S.put('lship', {no:'WB-2612002', custId:c, revenue:90000, status:'delivered', stops:[]});
      return RF.erpEntries(); }, [d(3)]);
    const svc = r.find(e => e.kind === 'fservice'), fr = r.filter(e => e.kind === 'freight');
    if(!svc || svc.doc.doctype !== 'Purchase Invoice' || svc.doc.items[0].rate !== 100000 || svc.doc.taxes[0].amount !== 7500 || svc.doc.items[0].dept !== 'Haulage') throw new Error(JSON.stringify(svc && svc.doc));
    if(fr.length !== 1 || fr[0].party !== 'Dangote Depot' || fr[0].doc.items[0].rate !== 250000 || fr[0].lines[0].code !== 'AR' || fr[0].ref !== 'FI-77' || fr[0].doc.due_date !== new Date(Date.parse(fr[0].date) + 14 * 864e5).toISOString().slice(0, 10)) throw new Error(JSON.stringify(fr));
  });
  await browser.close();
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
