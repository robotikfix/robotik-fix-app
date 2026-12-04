// Partner app now includes Stock, Workshop and Money (all on the garage's own phone)
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:8080/partner/index.html'); await page.waitForTimeout(1200);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n + ': ' + e.message.split('\n')[0]); } };
  const t0 = new Date().toISOString().slice(0, 10);
  await step('new tabs and Home tiles appear', async () => {
    const tabs = await page.$$eval('.tabs button, .tabs .tab', a => a.map(x => x.textContent.trim())); for(const w of ['Stock', 'Workshop', 'Money']) if(!tabs.some(x => x.includes(w))) throw new Error('tab ' + w + ' in ' + tabs.join('|'));
    await page.evaluate(() => showTab('home')); await page.waitForTimeout(300); const t = await page.textContent('#view-home');
    for(const w of ['Inventory', 'Labour Guide', 'Cash Book', 'Profit & Loss', 'Owed to Us', 'Profit per Job', 'Warranty & Comebacks']) if(!t.includes(w)) throw new Error('tile ' + w);
    for(const w of ['Fleet Tyres', 'Time Clock', 'Partners', 'Online payments']) if(t.includes(w)) throw new Error('should not show ' + w);
  });
  await step('stock: add an item, labour guide offers neutral suggestions', async () => {
    await page.evaluate(() => { RF.Store.put('item', {id:'p1', name:'Brake pads Corolla', costPrice:8000, sellPrice:14000, openingQty:6, reorderLevel:2}); showTab('stock'); }); await page.waitForTimeout(400);
    const t = await page.textContent('#view-stock'); if(!t.includes('Brake pads Corolla') || !t.includes('6 in stock')) throw new Error(t.slice(0, 300));
    await page.click('[data-seg=stock][data-k=labour]'); await page.waitForTimeout(300); const l = await page.textContent('#view-stock'); if(/Robotik Fix jobs/.test(l)) throw new Error('HQ wording');
  });
  await step('invoice shows the job costs card and profit', async () => {
    await page.evaluate(d => { setDocsLocal([{id:'pi1', type:'INVOICE', docNo:'INV-1', date:d, status:'Sent', custName:'Mr Ade', vehReg:'KJA 1', companyIdx:0, parts:[{qty:2, desc:'Brake pads Corolla', price:14000}], labour:[{qty:1, desc:'Brake service', price:10000}], vat:0, discountAmt:0, grand:38000, paymentEntries:[{id:'x1', date:d, amount:20000, method:'Cash'}], savedAt:new Date().toISOString()}]); }, t0);
    await page.reload(); await page.waitForTimeout(900); await page.evaluate(() => loadDoc('pi1')); await page.waitForTimeout(700);
    if(!(await page.isVisible('#rfWsDoc'))) throw new Error('no job costs card'); const t = await page.textContent('#rfWsDoc'); if(!/Profit on this job\s*₦22,000/.test(t)) throw new Error(t.slice(-250));
  });
  await step('money: P&L, owed, financial summary; no Online payments', async () => {
    await page.evaluate(() => showTab('money')); await page.waitForTimeout(400);
    const segs = await page.$$eval('[data-seg=money]', a => a.map(x => x.dataset.k)); if(segs.includes('pay') || !segs.includes('fin') || !segs.includes('owed')) throw new Error(segs.join());
    await page.click('[data-seg=money][data-k=fin]'); await page.waitForTimeout(400); const f = await page.textContent('#rfFin'); if(!f.includes('₦38,000') || !f.includes('₦18,000')) throw new Error(f.slice(0, 400));
    await page.click('[data-seg=money][data-k=owed]'); await page.waitForTimeout(400); if(!(await page.textContent('#view-money')).includes('Mr Ade')) throw new Error('owed list');
  });
  await step('workshop: dashboard, pay, suppliers open', async () => {
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(400);
    for(const k of ['dash', 'pay', 'sup', 'corp', 'come', 'tow']){ const b = await page.$('[data-seg=workshop][data-k=' + k + ']'); if(!b) throw new Error('no seg ' + k); await b.click(); await page.waitForTimeout(250); }
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
