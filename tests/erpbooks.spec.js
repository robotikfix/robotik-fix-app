// ERPNext for the workshop books (team database): engine switch, connection, account matching, posting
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
  await A.evaluate(([d1, d2]) => { const S = RF.Store;
    S.put('doc', {type:'INVOICE', docNo:'INV-T-001', companyIdx:0, date:d1, custName:'Dangote Logistics Ltd', vehReg:'APP 111 KJ', status:'Sent', labour:[{desc:'Wheel alignment', qty:1, price:15000}], parts:[{desc:'Brake pads', qty:1, price:15000}], vat:2250, grand:32250,
      paymentEntries:[{id:'p1', date:d2, amount:20000, method:'Cash'}]});
    S.put('doc', {type:'INVOICE', docNo:'INV-T-002', companyIdx:1, date:d1, custName:'Other company customer', status:'Sent', labour:[{desc:'x', qty:1, price:5000}], parts:[], vat:0, grand:5000, paymentEntries:[]});
    S.put('expense', {date:d2, company:0, cat:'Rent', amount:100000, method:'Cash', payee:'Landlord'}); S.put('income', {date:d2, company:0, cat:'Other income', amount:3000, method:'Cash'}); }, [d(4), d(2)]);
  const openAcct = async () => { await A.evaluate(() => window.showTab('money')); await A.waitForTimeout(300); await click('[data-seg="money"][data-k="acct"]'); await A.waitForTimeout(700); };
  await step('Money → Accounting has the engine switch for the chosen company', async () => {
    await openAcct(); const t = await A.textContent('#ebEngine'); if(!/ACCOUNTING ENGINE/.test(t) || !(await A.$('[data-eben="erpnext"]'))) throw new Error(t.slice(0, 200));
    await click('[data-eben="erpnext"]'); await A.waitForTimeout(800); const t2 = await A.textContent('#ebBody'); if(!/API key/.test(t2) || /Ask Robotik Fix/.test(t2)) throw new Error('connect form: ' + t2.slice(0, 200));
  });
  await step('connect; secret stays off the phone', async () => {
    await A.fill('#ebUrl', 'https://robotikfix.frappe.cloud'); await A.fill('#ebKey', 'k1'); await A.fill('#ebSec', 'top-secret-9'); await click('#ebGo'); await A.waitForTimeout(1200);
    const w = await get(); if(w.secret !== 'top-secret-9' || !w.books[0]) throw new Error(JSON.stringify(w).slice(0, 200));
    if(await A.evaluate(() => JSON.stringify(localStorage).includes('top-secret-9'))) throw new Error('secret on phone');
    const t = await A.textContent('#ebBody'); if(!/Connected/.test(t) || !/Robotik Fix Ltd/.test(t)) throw new Error(t.slice(0, 200));
  });
  await step('match accounts automatically, create the missing ones, save', async () => {
    await click('#ebAuto'); const m = await A.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-ebm]')].map(s => [s.dataset.ebm, s.value])));
    const C = await A.evaluate(() => { const a = RF.acctMap ? null : null; return null; });
    const want = {'Debtors - RFX':1, 'Cash - RFX':1, 'VAT - RFX':1, 'Rent - RFX':1}; for(const k of Object.keys(want)) if(!Object.values(m).includes(k)) throw new Error('not matched ' + k + ' ' + JSON.stringify(m));
    await click('#ebMk'); await A.waitForTimeout(6500); const w = await get(); if(!(w.created || []).some(x => x.root === 'Income') || !(w.created || []).some(x => x.root === 'Expense')) throw new Error('created ' + JSON.stringify(w.created));
    await click('#ebAuto'); await click('#ebSave'); await A.waitForTimeout(800); const codes = (await get()).books[0].map.codes || {}; if(Object.keys(codes).length < 8) throw new Error('saved ' + JSON.stringify(codes));
  });
  await step('post: invoice with customer, sales split, VAT; payment; expense; income; only this company', async () => {
    await click('#ebPost'); await A.waitForTimeout(1500); const w = await get(), E = w.posts[w.posts.length - 1], by = s => E.entries.find(e => e.desc.includes(s));
    if(E.book !== 0) throw new Error('book ' + E.book);
    const inv = by('Invoice INV-T-001'); if(!inv || inv.party !== 'Dangote Logistics Ltd' || inv.party_type !== 'Customer' || inv.party_kind !== 'Company') throw new Error('invoice ' + JSON.stringify(inv));
    const L = inv.lines; if(!(L[0].party && L[0].dr === 32250) || L.reduce((a, l) => a + l.dr - l.cr, 0) !== 0 || L.filter(l => l.cr).length !== 3) throw new Error('invoice lines ' + JSON.stringify(L));
    const pay = by('Payment received — INV-T-001'); if(!pay || pay.src.indexOf(':pay:') < 0 || !pay.lines[1].party || pay.lines[0].dr !== 20000) throw new Error('payment ' + JSON.stringify(pay));
    if(!by('Rent') || !by('Other income')) throw new Error('expense/income missing');
    if(E.entries.some(e => /INV-T-002/.test(e.desc))) throw new Error('other company posted into this book');
    if(E.entries.some(e => e.lines.reduce((a, l) => a + l.dr - l.cr, 0) !== 0)) throw new Error('unbalanced entry');
  });
  await step('second company is its own book with its own switch', async () => {
    await A.selectOption('#acC', '1'); await A.dispatchEvent('#acC', 'change'); await A.waitForTimeout(600);
    const on = await A.evaluate(() => (document.querySelector('[data-eben="erpnext"]') || {}).className); if(on === 'on') throw new Error('company 2 switched on by company 1');
    await click('[data-eben="erpnext"]'); await A.waitForTimeout(700); if(!(await A.$('#ebUrl'))) throw new Error('company 2 should ask for its own connection');
    const n = await A.evaluate(() => RF.erpBookEntries(1).map(e => e.desc).join('|')); if(!/INV-T-002/.test(n) || /INV-T-001/.test(n)) throw new Error(n);
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close(); process.exit(errors.length ? 1 : 0);
})();
