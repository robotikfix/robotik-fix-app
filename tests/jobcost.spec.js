// Job costs must not duplicate invoice lines, and the profit must count each part's cost once.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_start','doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(300); };
  const t0 = new Date().toISOString().slice(0, 10);
  await page.evaluate(d => {
    setDocsLocal([{id:'inv1', type:'INVOICE', docNo:'INV-2026-201', date:d, status:'Sent', custName:'Mrs Bisi', vehReg:'LSD 1', companyIdx:0, parts:[{qty:1, desc:'Brake pads Camry', price:30000}], labour:[{qty:1, desc:'Brake service', price:20000}], vat:0, discountAmt:0, grand:50000, paymentEntries:[], savedAt:new Date().toISOString()}]);
    RF.Store.put('item', {id:'it1', name:'Brake pads Camry', costPrice:9000, sellPrice:30000, openingQty:4, reorderLevel:1});
  }, t0);
  await page.reload(); await page.waitForTimeout(800);
  const rows = () => page.$$eval('#partsTable tbody tr .desc-input', a => a.map(x => x.value).filter(Boolean));
  await step('recording the cost of a part already on the invoice adds NO new line (even if ticked)', async () => {
    await page.evaluate(() => loadDoc('inv1')); await page.waitForTimeout(600);
    await c('#rfJpAdd'); if(await page.isChecked('#rfF_7')) throw new Error('add-line ticked by default');
    await page.fill('#rfF_0', 'Brake pads Camry'); await page.fill('#rfF_3', '1'); await page.fill('#rfF_4', '20000'); await page.check('#rfF_7');
    await c('#rfMs'); await page.waitForTimeout(300);
    const r = await rows(); if(r.length !== 1) throw new Error('lines: ' + JSON.stringify(r));
  });
  await step('profit counts the part once (bought cost ₦20,000, not stock cost + bought cost)', async () => {
    const t = await page.textContent('#rfWsDoc'); if(!/Profit on this job\s*₦30,000/.test(t)) throw new Error(t.slice(-300));
    const p = await page.evaluate(() => { const d = RF.Store.get('doc', 'inv1') || JSON.parse(localStorage.getItem('rf3_docs') || '[]').find(x => x.id === 'inv1'); const c = RF.jobCosts(d); return [c.stockCost, c.jp, c.cost]; });
    if(p.join() !== '0,20000,20000') throw new Error(p.join());
  });
  await step('Money summary and reports use the same cost', async () => {
    const p = await page.evaluate(d => { const x = RF.pnl(d, d); return [x.partsCost, x.gross, x.unknownCost]; }, t0); if(p.join() !== '20000,30000,0') throw new Error(p.join());
  });
  await step('a specially bought part is not taken out of stock', async () => {
    await c('.bottombar .btn-save'); await page.waitForTimeout(800);
    const q = await page.evaluate(() => RF.stockMap().get('it1')); if(q !== 4) throw new Error('stock ' + q);
  });
  await step('a new part with "add as new line" ticked is added once', async () => {
    await c('#rfJpAdd'); await page.fill('#rfF_0', 'Oil filter'); await page.fill('#rfF_3', '1'); await page.fill('#rfF_4', '3000'); await page.check('#rfF_7'); await c('#rfMs');
    const r = await rows(); if(r.length !== 2 || r[1] !== 'Oil filter') throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
