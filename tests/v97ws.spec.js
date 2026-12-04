// v9.7 workshop / garage controls: phone numbers, currencies, job cost snapshots, stock adjustments
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const open = async u => { const c = await browser.newContext({viewport:{width:390, height:844}}); await c.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    const p = await c.newPage(); p.on('pageerror', e => errors.push(u + ' pageerror: ' + e.message)); p.on('dialog', d => d.accept()); await p.goto(u); await p.waitForTimeout(900); return p; };
  const R = await open('http://localhost:8080/index.html'), G = await open('http://localhost:8080/garage/');
  await step('Nigerian editions keep +234 for local numbers; international numbers kept as typed (H03)', async () => {
    const r = await R.evaluate(() => [RF.waPhone('0803 251 6258'), RF.waPhone('+44 7700 900123'), RF.waPhone('00233 24 412 3456')]);
    if(JSON.stringify(r) !== JSON.stringify(['2348032516258', '447700900123', '233244123456'])) throw new Error(JSON.stringify(r));
  });
  await step('global edition does not assume +234 (H04)', async () => {
    const r = await G.evaluate(() => { const a = [RF.dialCode(), RF.waPhone('024 412 3456')]; RF.Store.saveSetting({dialCode:'233'}); a.push(RF.waPhone('024 412 3456')); return a; });
    if(r[0] === '234' || r[1].startsWith('234') || r[2] !== '233244123456') throw new Error(JSON.stringify(r));
  });
  await step('invoice keeps the parts cost of its day (E06)', async () => {
    const r = await R.evaluate(() => { const S = RF.Store, it = S.put('item', {name:'Brake pads test', costPrice:9000, sellPrice:15000});
      const d = RF.snapCost({type:'INVOICE', docNo:'INV-C-1', parts:[{desc:'Brake pads test', qty:2, price:15000}], labour:[]});
      S.put('item', Object.assign({}, it, {costPrice:12000})); const again = RF.snapCost(d); return [d.parts[0].costAt, again.parts[0].costAt]; });
    if(r[0] !== 9000 || r[1] !== 9000) throw new Error(JSON.stringify(r));
  });
  await step('stock adjustment needs a reason (F09)', async () => {
    const r = await R.evaluate(() => { try{ RF.Store.put('stockmove', {itemId:'x', qty:-1, type:'adjust', date:'2026-12-01'}); return 'saved'; }catch(e){ return e.message; } });
    if(!/reason/.test(r)) throw new Error(r);
  });
  await step('companies in different currencies are reported separately (H17)', async () => {
    const r = await R.evaluate(async () => { if(COMPANIES.length < 2) return 'skip'; COMPANIES[1].currency = 'USD'; window.showTab('money'); await new Promise(x => setTimeout(x, 300)); const b = document.querySelector('[data-seg="money"][data-k="reports"]'); if(b) b.click(); await new Promise(x => setTimeout(x, 500));
      const s = document.getElementById('bkCo'); return [RF.mixedCurrencies(), s ? [...s.options].map(o => o.value).join(',') : 'none']; });
    if(r !== 'skip' && (r[0] !== true || /all/.test(r[1]))) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
