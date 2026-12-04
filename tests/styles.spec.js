// v6.1 document styles in the garage editions: header designs, layouts, letterhead, brand colour.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:800, height:1100}, locale:'en-GH'});
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  await page.goto('http://localhost:8080/garage/index.html'); await page.waitForTimeout(1200);
  await page.fill('#rfB1Name', 'ACCRA AUTO SERVICES LTD'); await page.fill('#rfB1Branch', 'Spintex branch'); await page.fill('#rfB1Addr', '24 Spintex Road, Accra'); await page.fill('#rfB1Tel', '+233 24 000 0000'); await page.fill('#rfB1Email', 'hello@accraauto.com'); await page.fill('#rfB1TaxR', '15');
  await c('#rfBSave'); await page.waitForTimeout(300);
  await step('DOCUMENT STYLE card with 5 headers, 4 layouts, 5 letterheads', async () => { const n = await page.$$eval('[data-sty]', b => b.map(x => x.dataset.sty)); const cnt = k => n.filter(x => x === k).length; if(cnt('header') !== 5 || cnt('layout') !== 4 || cnt('letter') !== 5) throw new Error(n.join()); });
  const setStyle = async (h, l, col) => { await page.evaluate(() => showTab('sync')); await page.waitForTimeout(200); await c(`[data-sty=header][data-k=${h}]`); await c(`[data-sty=layout][data-k=${l}]`); if(col) await c(`[data-styc="${col}"]`); await c('#rfStySave'); };
  await page.evaluate(d => setDocsLocal([{id:'d1', type:'INVOICE', docNo:'INV-2026-001', date:d, status:'Sent', custName:'Ghana Haulage Ltd', custAddress:'Tema Harbour, Tema', custPhone:'+233 20 111 2222', vehReg:'GR 2241-22', vehMakeModel:'Toyota Hilux 2021', vehKm:'88120', companyIdx:0,
    parts:[{qty:'2',desc:'Front brake pads',price:'650'},{qty:'1',desc:'Brake fluid DOT4',price:'120'}], labour:[{qty:'1',desc:'Brake service',price:'300'},{qty:'1',desc:'Wheel alignment',price:'250'}], subtotal:1970, vat:295.5, vatApplied:'YES', grand:2265.5, notes:'', bankName:'GCB Bank', bankAcctName:'Accra Auto Services Ltd', bankAcctNo:'1234567890', paymentEntries:[], savedAt:d + 'T08:00:00Z'}]), new Date().toISOString().slice(0, 10));
  const pdf = async name => { await page.evaluate(() => { showTab('doc'); }); await page.evaluate(() => loadDoc('d1')); await page.waitForTimeout(700); await page.evaluate(() => { RF.headerPrep(); RF.compactPrep(); }); await page.emulateMedia({media:'print'}); await page.waitForTimeout(200);
    await page.pdf({path:'/tmp/sty-' + name + '.pdf', format:'A4', printBackground:true}); await page.emulateMedia({media:'screen'}); };
  const combos = [['classic', 'compact', null], ['banner', 'modern', '#0B6E4F'], ['centered', 'ink', null], ['split', 'classic', '#7A1F1F'], ['minimal', 'compact', '#111827']];
  for(const [h, l, col] of combos) await step('print ' + h + ' header + ' + l + ' layout', async () => { await setStyle(h, l, col); const st = await page.evaluate(() => RF.docStyle()); if(st.header !== h || st.layout !== l) throw new Error(JSON.stringify(st)); await pdf(h + '-' + l); });
  await step('letterhead design used by letters', async () => { await page.evaluate(() => showTab('sync')); await c('[data-sty=letter][data-k=banner]'); await c('#rfStySave');
    const html = await page.evaluate(() => RF.letterHtml({companyIdx:0, ref:'LTR-2026-001', date:'2026-11-12', subject:'Test', body:'Hello'})); if(!html.includes('rf-hd') || !html.includes('Spintex branch')) throw new Error('no designed header'); });
  if(errors.length) console.log(errors.length + ' FAILED', errors); else console.log('NO ERRORS');
  await browser.close();
})();
