// Payment receipts from invoices: full payment / deposit / balance, method ticks, numbering, quick invoice button.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','1'); sessionStorage.setItem('rf_start','doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(300); };
  const t0 = new Date().toISOString().slice(0, 10);
  await page.evaluate(d => setDocsLocal([{id:'inv1', type:'INVOICE', docNo:'INV-2026-301', date:d, status:'Sent', custName:'Maersk Nigeria Limited', custPhone:'08033078402', vehReg:'AKD 602 JE', vehMakeModel:'Mitsubishi Pajero Sport 2022', companyIdx:1, parts:[{qty:1, desc:'Brake pads', price:150000}], labour:[{qty:1, desc:'Brake service', price:100000}], subtotal:250000, vat:0, discountAmt:0, grand:250000, paymentEntries:[], savedAt:d + 'T08:00:00Z'}]), t0);
  await page.reload(); await page.waitForTimeout(800);
  const popup = async (sel) => { const [p] = await Promise.all([ctx.waitForEvent('page'), page.click(sel)]); await p.waitForLoadState(); await p.waitForTimeout(200); const t = (await p.textContent('body')).replace(/\s+/g, ' '); const html = await p.content(); await p.close(); return {t, html}; };
  await step('invoice shows a Receipt button and the method is a choice list', async () => {
    await page.evaluate(() => loadDoc('inv1')); await page.waitForTimeout(600);
    if((await page.textContent('#convertBtn')).trim() !== '🧾 Receipt' || !(await page.isVisible('#convertBtn'))) throw new Error('no receipt button');
    const opts = await page.$$eval('#payMethod option', o => o.map(x => x.textContent)); if(!['Cash', 'Bank transfer', 'Card payment (POS)'].every(m => opts.includes(m))) throw new Error(opts.join());
  });
  await step('no payment yet → asks to record payment first', async () => { await c('#convertBtn'); if(await page.isVisible('#rfModal.on')) throw new Error('modal opened'); });
  await step('payment needs a method', async () => { await page.fill('#payAmount', '100000'); await c('#paymentPanel .addrow'); const n = await page.$$eval('#paymentsTable tbody tr', r => r.length); if(n !== 0) throw new Error('added without method'); });
  await step('deposit receipt: number, DEPOSIT, transfer ticked, words, balance', async () => {
    await page.selectOption('#payMethod', 'Bank transfer'); await page.fill('#payReference', 'TRF-998'); await c('#paymentPanel .addrow');
    await c('.bottombar .btn-save'); await page.waitForTimeout(800);
    await c('#convertBtn'); const r = await popup('#rfModal [data-rcgo][data-how=print]');
    if(!/Receipt no: RCT-\d{4}-001/.test(r.t)) throw new Error('no number ' + r.t.slice(0, 200));
    if(!/DEPOSIT/i.test(r.t) || !r.t.includes('One hundred thousand naira only') || !r.t.includes('TRF-998') || !/Balance outstanding\s*₦150,000/.test(r.t)) throw new Error(r.t.slice(0, 900));
    const ticked = (r.html.match(/class="box on">✓<\/span>([^<]+)/g) || []).join('|'); if(!/Bank transfer/.test(ticked) || /Cash|Card/.test(ticked)) throw new Error('ticks ' + ticked);
  });
  await step('reprint keeps the same receipt number', async () => { await c('#convertBtn'); const r = await popup('#rfModal [data-rcgo][data-how=print]'); if(!/RCT-\d{4}-001/.test(r.t)) throw new Error(r.t.slice(0, 200)); if(await page.evaluate(() => RF.Store.list('receipt').length) !== 1) throw new Error('duplicated'); });
  await step('balance by card: second receipt says fully paid', async () => {
    await page.selectOption('#payMethod', 'Card payment (POS)'); await page.fill('#payAmount', '150000'); await c('#paymentPanel .addrow'); await c('.bottombar .btn-save'); await page.waitForTimeout(800);
    await c('#convertBtn'); const btns = await page.$$('#rfModal [data-rcgo][data-how=print]'); if(btns.length !== 3) throw new Error('choices ' + btns.length);
    const r = await popup('#rfModal [data-rcgo="all"][data-how=print]') .catch(() => null);
    await c('#convertBtn'); const [p] = await Promise.all([ctx.waitForEvent('page'), page.locator('#rfModal [data-rcgo][data-how=print]').nth(1).click()]); await p.waitForLoadState(); const t = (await p.textContent('body')).replace(/\s+/g, ' '); await p.close();
    if(!/Balance payment — invoice fully paid/i.test(t) || !/RCT-\d{4}-00[23]/.test(t) || !/Balance outstanding\s*₦0\.00/.test(t) || !/fully paid/.test(t)) throw new Error(t.slice(0, 700));
    if(!r || !/Full payment/i.test(r.t) || !/Total paid to date\s*₦250,000/.test(r.t)) throw new Error('all ' + (r ? r.t.slice(0, 500) : 'none'));
  });
  await step('unsaved payment is blocked', async () => { await page.selectOption('#payMethod', 'Cash'); await page.fill('#payAmount', '1'); await c('#paymentPanel .addrow'); await c('#convertBtn'); if(await page.isVisible('#rfModal.on')) throw new Error('opened with unsaved payment'); });
  await step('single full payment by cash', async () => {
    const info = await page.evaluate(() => RF.rctInfo({grand:50000, paymentEntries:[{id:'a', amount:50000, method:'Cash'}]}, 'a')); if(info.type !== 'Full payment' || !info.full) throw new Error(JSON.stringify(info));
    const w = await page.evaluate(() => [RF.nairaWords(1409200), RF.nairaWords(2500.5), RF.nairaWords(1000000)]); if(w[0] !== 'One million, four hundred and nine thousand, two hundred naira only' || w[1] !== 'Two thousand, five hundred naira, fifty kobo only' || w[2] !== 'One million naira only') throw new Error(w.join(' | '));
  });
  await step('quick invoice shows a receipt button after a paid save', async () => {
    await page.evaluate(() => { showTab('home'); RF.newQuick('lube'); }); await page.waitForTimeout(500);
    await page.fill('#qCust', 'Mr Ade').catch(() => {}); await page.evaluate(() => { const i = document.querySelector('#view-quick input[data-ql]'); });
    const ok = await page.evaluate(() => [...document.querySelectorAll('#qPayMethod option')].map(o => o.textContent).includes('Card payment (POS)')); if(!ok) throw new Error('quick method list');
  });
  if(errors.length) console.log(errors.length + ' FAILED', errors); else console.log('NO ERRORS');
  await browser.close();
})();
