const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  for(const ed of ['', 'garage/']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.route(/html2pdf/, r => r.abort()); // the test checks the fallback used when the PDF tool cannot load
    const page = await ctx.newPage(); const E = ed ? 'global' : 'robotik';
    page.on('pageerror', e => errors.push(E + ' pageerror: ' + e.message)); page.on('dialog', d => d.accept());
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(E + ' console: ' + m.text()); });
    const step = async (n, fn) => { try{ await fn(); console.log('✓', E, n); }catch(e){ console.log('✗', E, n, e.message.split('\n')[0].slice(0, 300)); errors.push(E + ' ' + n); } };
    const c = async s => { await page.click(s); await page.waitForTimeout(250); };
    await page.goto('http://localhost:8080/' + ed); await page.waitForTimeout(1400); if(await page.$('#rfLanding.on .lc')) await c('#rfLanding.on .lc');
    const prints = []; await page.exposeFunction('__cap', h => prints.push(h));
    await page.evaluate(() => { window.open = (u) => { if(u) { window.__op = u; return {}; } let buf = ''; return {document:{write:s => buf += s, close:() => window.__cap(buf)}}; };
      window.askConfirm = () => Promise.resolve(true);
      RF.Store.put('item', {id:'it_jack', name:'Trolley Jack 3 Tonne', partNo:'TJ-3000', sellPrice:85000, openingQty:10, reorderLevel:2, cat:'Tools'}); });
    const row = async k => page.locator('#slItems [data-i]').nth(k);
    await step('Home tile opens Sales & Supplies', async () => {
      await page.evaluate(() => window.showTab('home')); await page.waitForTimeout(300);
      await page.click('.rf-tile:has-text("Sales & Supplies")'); await page.waitForTimeout(400);
      if(!await page.$('[data-slnew="QUOTATION"]')) throw new Error('no sales screen');
    });
    let qNo;
    await step('Quotation with inventory items + 2 photos', async () => {
      await c('[data-slnew="QUOTATION"]');
      await page.fill('#slCuName', 'Bayo Adeyemi'); await page.fill('#slCuOrg', 'Bayo Transport Ltd'); await page.fill('#slCuPhone', '08031234567'); await page.fill('#slCuAddr', '12 Allen Avenue, Ikeja');
      let r = await row(0); await r.locator('.sd').fill('Trolley Jack 3 Tonne'); await r.locator('.sd').dispatchEvent('change'); await page.waitForTimeout(300);
      r = await row(0); if(await r.locator('.sp').inputValue() !== 'TJ-3000' || await r.locator('.sr').inputValue() !== '85000') throw new Error('inventory fill');
      await r.locator('.sq').fill('2');
      await c('#slAdd'); r = await row(1); await r.locator('.sd').fill('Angle Grinder 9 inch'); await r.locator('.sp').fill('AG-230'); await r.locator('.sr').fill('65000'); await r.locator('.su').selectOption('set');
      await page.check('#slVat'); await page.fill('#slDisc', '5');
      await page.setInputFiles('[data-slph="0"]', __dirname + '/fixtures/jack.jpg'); await page.waitForTimeout(1200);
      await page.fill('#slCap0', '3-tonne trolley jack');
      await page.setInputFiles('[data-slph="1"]', __dirname + '/fixtures/grinder.jpg'); await page.waitForTimeout(1200);
      await page.fill('#slCap1', '9-inch angle grinder');
      if(await page.$$eval('[data-slph]', x => x.length) < 3) throw new Error('photo slots');
      await c('#slSave'); await page.waitForTimeout(500);
      const q = await page.evaluate(() => RF.Store.list('sale').find(x => x.type === 'QUOTATION'));
      qNo = q.no;
      const exp = (2 * 85000 + 65000) * 0.95; const vr = await page.evaluate(() => RF.vatRate ? RF.vatRate(0) : null);
      if(!/^SQ-\d{4}-001$/.test(q.no) || q.items.length !== 2 || q.photos.length !== 2 || q.photos[0].cap !== '3-tonne trolley jack' || !/^data:image\/jpeg/.test(q.photos[0].src) || q.items[0].itemId !== 'it_jack') throw new Error(JSON.stringify({no:q.no, n:q.items.length, ph:q.photos.length, cap:q.photos[0] && q.photos[0].cap, it:q.items[0].itemId}));
      const vr2 = await page.evaluate(() => window.RF_VAT_RATE || 0); if(Math.abs(q.grand - exp * (1 + vr2)) > 1) throw new Error("grand " + q.grand + " vs " + exp * (1 + vr2));
      if(q.photos[0].src.length > 250000) throw new Error('photo too big ' + q.photos[0].src.length);
      await page.screenshot({path:`${__dirname}/shots/sales-${E}-quote.png`, fullPage:true});
    });
    await step('Quotation printout', async () => {
      await c('#slPrint'); await page.waitForTimeout(400); const p = prints.pop() || '';
      if(!/<h1>QUOTATION<\/h1>/.test(p) || !/PRODUCT PHOTOS/.test(p) || (p.match(/<figure>/g) || []).length !== 2 || !/Valid until/.test(p) || !/TJ-3000/.test(p) || !/9-inch angle grinder/.test(p)) throw new Error('print content');
      require('fs').writeFileSync(`${__dirname}/shots/sales-${E}-quote.html`, p);
    });
    await step('Share PDF falls back to print without the PDF tool', async () => { await c('#slShare'); await page.waitForTimeout(500); if(!/QUOTATION/.test(prints.pop() || '')) throw new Error('no fallback'); });
    await step('Quotation → Invoice, part payment, Money + stock', async () => {
      await c('[data-slconv="INVOICE"]'); await page.waitForTimeout(300);
      if(await page.$('[data-slph]')) throw new Error('photos on invoice editor');
      await c('#slSave'); await page.waitForTimeout(400);
      const inv = await page.evaluate(() => RF.Store.list('sale').find(x => x.type === 'INVOICE'));
      if(!/^SI-\d{4}-001$/.test(inv.no) || inv.fromNo !== qNo || inv.items.length !== 2) throw new Error(JSON.stringify(inv));
      await page.fill('#slPAmt', '100000'); await page.selectOption('#slPMeth', 'Bank transfer'); await c('#slPAdd'); await page.waitForTimeout(500);
      const st = await page.evaluate(() => { const s = RF.Store.list('sale').find(x => x.type === 'INVOICE'); return {st:RF.salStatus(s), bal:RF.salTotals(s).bal, grand:s.grand}; });
      if(st.st !== 'Part paid' || Math.abs(st.bal - (st.grand - 100000)) > 1) throw new Error(JSON.stringify(st));
      const sm = await page.evaluate(() => RF.Store.list('stockmove').filter(m => m.itemId === 'it_jack').map(m => m.qty)); if(sm.join() !== '-2') throw new Error('stock ' + sm);
      await page.evaluate(() => window.showTab('money')); await page.waitForTimeout(300);
      await page.evaluate(() => { const b = [...document.querySelectorAll('[data-seg]')].find(x => /Owed/.test(x.textContent)); if(b) b.click(); }); await page.waitForTimeout(400);
      const owed = await page.textContent('#view-money'); if(!owed.includes(inv.no)) throw new Error('not in owed');
      await page.evaluate(() => { const b = [...document.querySelectorAll('[data-seg]')].find(x => /Confirm/.test(x.textContent)); if(b) b.click(); }); await page.waitForTimeout(400);
      if(!(await page.textContent('#view-money')).includes(inv.no)) throw new Error('not in transfer confirm');
      await page.evaluate(no => { [...document.querySelectorAll('[data-seg]')].find(x => /Owed/.test(x.textContent)).click(); }, inv.no); await page.waitForTimeout(400);
      await page.click(`#view-money button:has-text("Open")`); await page.waitForTimeout(500);
      if(await page.inputValue('#slCuName') !== 'Bayo Adeyemi') throw new Error('open from owed');
      await c('#slPrint'); await page.waitForTimeout(300); const p = prints.pop() || ''; if(!/<h1>INVOICE<\/h1>/.test(p) || !/Balance due/.test(p) || /PRODUCT PHOTOS/.test(p)) throw new Error('invoice print');
      require('fs').writeFileSync(`${__dirname}/shots/sales-${E}-invoice.html`, p);
    });
    await step('Invoice → Delivery note (no prices, receiver lines)', async () => {
      await c('[data-slconv="DELIVERY NOTE"]'); await page.fill('#slDBy', 'Musa (driver)'); await page.selectOption('#slStatus', 'Delivered'); await c('#slSave'); await page.waitForTimeout(400);
      const dn = await page.evaluate(() => RF.Store.list('sale').find(x => x.type === 'DELIVERY NOTE')); if(!/^DN-\d{4}-001$/.test(dn.no)) throw new Error(dn.no);
      const sm = await page.evaluate(() => RF.Store.list('stockmove').filter(m => m.itemId === 'it_jack' && m.qty).length); if(sm !== 1) throw new Error('DN moved stock');
      await c('#slPrint'); await page.waitForTimeout(300); const p = prints.pop() || '';
      if(!/<h1>DELIVERY NOTE<\/h1>/.test(p) || /Unit price/.test(p) || !/Received in good condition/.test(p) || !/Musa/.test(p)) throw new Error('dn print');
      require('fs').writeFileSync(`${__dirname}/shots/sales-${E}-dn.html`, p);
    });
    await step('List, filter, search', async () => {
      await page.evaluate(() => { [...document.querySelectorAll('[data-seg]')].find(x => /Saved/.test(x.textContent)).click(); }); await page.waitForTimeout(400);
      if(await page.$$eval('[data-slopen]', x => x.length) !== 3) throw new Error('list');
      await page.selectOption('#slF', 'INVOICE'); await page.waitForTimeout(300); if(await page.$$eval('[data-slopen]', x => x.length) !== 1) throw new Error('filter');
      await page.selectOption('#slF', ''); await page.fill('#slQ', 'grinder'); await page.waitForTimeout(700); if(await page.$$eval('[data-slopen]', x => x.length) !== 3) throw new Error('search');
      await page.fill('#slQ', 'zzz'); await page.waitForTimeout(700); if(await page.$$eval('[data-slopen]', x => x.length) !== 0) throw new Error('search none');
      await page.fill('#slQ', ''); await page.waitForTimeout(700);
      await page.screenshot({path:`${__dirname}/shots/sales-${E}-list.png`, fullPage:true});
    });
    await step('survives reload', async () => { await page.reload(); await page.waitForTimeout(1300); if(await page.evaluate(() => RF.Store.list('sale').length) !== 3) throw new Error('lost'); });
    await ctx.close();
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
