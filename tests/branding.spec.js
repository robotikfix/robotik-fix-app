const { chromium } = require('playwright');
const { PNG } = (() => { try{ return require('pngjs'); }catch(e){ return {}; } })();
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(900);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(200); };
  // a signature-like PNG with transparency, and two "logo" images (plain coloured blocks)
  const mkImg = (w, h, color, alpha) => page.evaluate(([w, h, color, alpha]) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); if(!alpha){ g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); } g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 6; g.beginPath(); g.moveTo(10, h - 15); g.bezierCurveTo(w * .3, 5, w * .5, h, w - 10, 12); g.stroke(); if(!alpha){ g.fillRect(w * .3, h * .3, w * .4, h * .4); } return cv.toDataURL('image/png').split(',')[1]; }, [w, h, color, alpha]);
  const sig1 = Buffer.from(await mkImg(300, 90, '#123c8a', true), 'base64'), sig2 = Buffer.from(await mkImg(300, 90, '#8a1212', true), 'base64');
  const logoA = Buffer.from(await mkImg(160, 80, '#c00', false), 'base64'), logoB = Buffer.from(await mkImg(160, 80, '#333', false), 'base64');

  await step('company 1 details + TIN', async () => {
    await page.selectOption('#companySelect', '0'); await page.dispatchEvent('#companySelect', 'change'); await page.waitForTimeout(150);
    const v = await page.evaluate(() => [bankName.value, bankAcctNo.value, tinNumber.value]); if(v.join('|') !== 'First Bank of Nigeria|2044099233|26075524-0001') throw new Error(v.join('|'));
  });
  await step('company 2: Wema Bank + TIN', async () => {
    await page.selectOption('#companySelect', '1'); await page.dispatchEvent('#companySelect', 'change'); await page.waitForTimeout(150);
    const v = await page.evaluate(() => [bankName.value, bankAcctName.value, bankAcctNo.value, tinNumber.value]); if(v.join('|') !== 'Wema Bank Plc|Robotik Fix Automobile Services Limited|0127162504|33699501-0001') throw new Error(v.join('|'));
  });
  await step('notes: 7-day validity only on quotations', async () => {
    const t0 = await page.inputValue('#docType'), n0 = await page.inputValue('#notes'); if(t0 !== 'JOB CARD' || /7 days/.test(n0)) throw new Error('jobcard: ' + n0);
    await page.selectOption('#docType', 'QUOTATION'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(150);
    if(!/valid for 7 days/.test(await page.inputValue('#notes'))) throw new Error('quote note missing');
    await page.selectOption('#docType', 'INVOICE'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(150);
    const n2 = await page.inputValue('#notes'); if(/7 days/.test(n2) || !/invoice number/.test(n2)) throw new Error('invoice: ' + n2);
    await page.fill('#notes', 'Custom note kept'); await page.selectOption('#docType', 'QUOTATION'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(150);
    if(await page.inputValue('#notes') !== 'Custom note kept') throw new Error('custom note overwritten');
  });
  await step('convert quotation → invoice drops validity line', async () => {
    await page.fill('#notes', ''); await page.selectOption('#docType', 'QUOTATION'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(150);
    await page.fill('#custName', 'Test Customer'); await page.click('.bottombar .btn-save'); await page.waitForTimeout(500);
    await page.evaluate(() => { window.__ac = window.askConfirm; window.askConfirm = () => Promise.resolve(true); });
    await page.click('#convertBtn'); await page.waitForTimeout(500);
    const t = await page.inputValue('#docType'), n = await page.inputValue('#notes'); if(t !== 'INVOICE' || /7 days/.test(n)) throw new Error(t + ': ' + n);
  });
  await step('default brands footer text', async () => {
    const t = await page.textContent('#rfMakesFooter'); if(!/Toyota · Lexus · Mitsubishi · Mercedes-Benz · Kia · Hyundai · Land Rover/.test(t)) throw new Error(t);
  });
  await step('upload signatures for both companies + footer logos', async () => {
    await c('#tabSyncBtn');
    await page.setInputFiles('#rfSigFile1', {name:'s1.png', mimeType:'image/png', buffer:sig1}); await page.waitForTimeout(300);
    // v6: second company profile is always shown (no collapsed section)
    await page.setInputFiles('#rfSigFile2', {name:'s2.png', mimeType:'image/png', buffer:sig2}); await page.waitForTimeout(300);
    await page.setInputFiles('#rfFLFile', [{name:'Toyota.png', mimeType:'image/png', buffer:logoA}, {name:'Lexus.png', mimeType:'image/png', buffer:logoB}]); await page.waitForTimeout(500);
    const n = await page.$$eval('#rfFLList img', x => x.length); if(n !== 2) throw new Error('logos ' + n);
    await c('#rfBSave'); await page.waitForTimeout(300);
    const b = await page.evaluate(() => RF.Store.setting().brand); if(!b.companies[0].signature || !b.companies[1].signature || b.footerLogos.length !== 2 || b.companies[1].bankAcctNo !== '0127162504' || b.companies[0].tin !== '26075524-0001') throw new Error(JSON.stringify({s0:!!b.companies[0].signature, s1:!!b.companies[1].signature, fl:b.footerLogos.length, acc:b.companies[1].bankAcctNo}));
  });
  await step('signature switches with company on the document', async () => {
    await c('#tabDocBtn');
    const s1 = await page.evaluate(() => (document.querySelector('#bankCard img.rf-sig') || {}).src);
    await page.selectOption('#companySelect', '0'); await page.dispatchEvent('#companySelect', 'change'); await page.waitForTimeout(200);
    const s0 = await page.evaluate(() => (document.querySelector('#bankCard img.rf-sig') || {}).src);
    if(!s0 || !s1 || s0 === s1) throw new Error('signature not switching');
    const n = await page.$$eval('#rfMakesFooter img', x => x.length); if(n !== 2) throw new Error('footer logos ' + n);
  });
  await page.emulateMedia({media:'print'}); await page.setViewportSize({width:794, height:1123});
  const el = await page.$('#bankCard'); await el.scrollIntoViewIfNeeded();
  await page.screenshot({path:__dirname + '/shots/b-print-bottom.png', fullPage:true});
  await page.emulateMedia({media:'screen'}); await page.setViewportSize({width:390, height:844});
  await step('report hides brands footer', async () => {
    await page.selectOption('#docType', 'INSPECTION REPORT'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(200);
    if(await page.isVisible('#rfMakesFooter')) throw new Error('footer visible in report');
    const sig = await page.evaluate(() => [...document.querySelectorAll('.signrow > div')].some(d => /Workshop Manager/.test(d.textContent) && d.querySelector('img.rf-sig'))); if(!sig) throw new Error('report signature missing');
  });
  await step('quick invoice print has signature + logos', async () => {
    let html = ''; await page.exposeFunction('__cap', h => html = h); await page.evaluate(() => { window.open = () => { let b = ''; return {document:{write:s => b += s, close:() => window.__cap(b)}}; }; });
    await c('#rfTab_quick'); await c('[data-qnew=lube]'); await page.selectOption('#qCo', '1');
    await page.fill('#qCust', 'Sig Test'); await page.locator('#qLines tbody tr').first().locator('.qq').fill('4'); await page.locator('#qLines tbody tr').first().locator('.qp').fill('6000');
    await c('#qPrint'); await page.waitForTimeout(500);
    if(!html.includes('Wema Bank Plc') || !html.includes('0127162504') || (html.match(/data:image\/png/g) || []).length < 3) throw new Error('quick print missing items');
    const pv = await ctx.newPage(); await pv.setViewportSize({width:794, height:1000}); await pv.setContent(html.replace(/<script>[\s\S]*?<\/script>/, '')); await pv.screenshot({path:__dirname + '/shots/b-quick-print.png', fullPage:true}); await pv.close();
  });
  await step('older saved settings get Wema + TINs filled in', async () => {
    await page.evaluate(() => { const b = RF.Store.setting().brand; b.companies[1].bankAcctNo = ''; b.companies[1].bankName = ''; b.companies[1].tin = ''; b.companies[0].tin = ''; RF.Store.saveSetting({brand:b}); });
    await page.waitForTimeout(300); await c('#tabDocBtn'); await page.selectOption('#companySelect', '1'); await page.dispatchEvent('#companySelect', 'change'); await page.waitForTimeout(200);
    const v = await page.evaluate(() => [bankName.value, bankAcctNo.value, tinNumber.value]); if(v.join('|') !== 'Wema Bank Plc|0127162504|33699501-0001') throw new Error(v.join('|'));
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close();
})();
