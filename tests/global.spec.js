// Robotik Garage Manager (global edition): own branding, unlimited company/branch profiles, currency & tax per profile, no Robotik-only features.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, locale:'en-GH'});
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|serviceWorker/i.test(m.text())) errors.push('console: ' + m.text()); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 400)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  await page.goto('http://localhost:8080/garage/index.html'); await page.waitForTimeout(1500);
  await step('first run opens setup with welcome and guessed currency (Ghana → GHS)', async () => {
    const t = await page.textContent('body'); if(!t.includes('Welcome! Enter your garage details')) throw new Error('no welcome');
    if(await page.inputValue('#rfB1Cur') !== 'GHS') throw new Error('cur ' + await page.inputValue('#rfB1Cur'));
  });
  await step('tabs: no Partners, Send, Plug-ins; has Team', async () => { const tabs = await page.$$eval('.tabs button', b => b.filter(x => x.offsetParent).map(x => x.textContent.trim())); if(tabs.some(x => /Partner|Send to|Plug/.test(x)) || !tabs.includes('Team')) throw new Error(tabs.join('|')); if(!tabs.includes('Customers')) throw new Error(tabs.join('|')); });
  await step('save main company + a branch in another currency', async () => {
    await page.fill('#rfBShort', 'Accra Auto'); await page.fill('#rfB1Name', 'ACCRA AUTO SERVICES LTD'); await page.fill('#rfB1Addr', 'Spintex Road, Accra'); await page.fill('#rfB1Tel', '+233 24 000 0000');
    await page.fill('#rfB1TaxN', 'VAT'); await page.fill('#rfB1TaxR', '15');
    await c('#rfBAdd'); await page.fill('#rfB2Branch', 'Lomé branch'); await page.fill('#rfB2Addr', 'Boulevard du 13 Janvier, Lomé'); await page.selectOption('#rfB2Cur', 'XOF'); await page.fill('#rfB2TaxN', 'TVA'); await page.fill('#rfB2TaxR', '18');
    await c('#rfBSave'); await page.waitForTimeout(400);
    const comps = await page.evaluate(() => COMPANIES.map(c => [c.name, c.branch, c.currency, c.taxName, c.taxRate]));
    if(comps.length !== 2 || comps[1][1] !== 'Lomé branch' || comps[1][2] !== 'XOF' || comps[0][4] !== 15) throw new Error(JSON.stringify(comps));
  });
  await step('invoice in GHS with VAT 15%', async () => {
    await page.evaluate(() => { showTab('doc'); document.getElementById('companySelect').value = '0'; applyCompany(0); }); await page.waitForTimeout(300);
    await page.selectOption('#docType', 'INVOICE'); await page.waitForTimeout(300);
    await page.evaluate(() => { const r = document.querySelector('#partsTable tbody tr'); const ins = r.querySelectorAll('input'); ins[0].value = '2'; ins[1].value = 'Brake pads'; ins[2].value = '500'; ins.forEach(i => i.dispatchEvent(new Event('input', {bubbles:true}))); });
    await page.selectOption('#vatToggle', 'YES'); await page.waitForTimeout(300);
    const t = (await page.textContent('#totalsCard')).replace(/\s+/g, ' ');
    if(!t.includes('GH₵ 1,000.00') && !t.includes('GH₵1,000.00')) throw new Error(t.slice(0, 300));
    if(!t.includes('VAT (15%)') || !/GH₵ ?150\.00/.test(t)) throw new Error('vat ' + t.slice(0, 400));
    const hdr = await page.textContent('#printHeader'); if(!hdr.includes('ACCRA AUTO SERVICES LTD') || /Robotik/i.test(hdr)) throw new Error(hdr);
  });
  await step('switching to the Lomé branch shows CFA with TVA 18% and the branch on the header', async () => {
    await page.selectOption('#companySelect', '1'); await page.waitForTimeout(400);
    const t = (await page.textContent('#totalsCard')).replace(/\s+/g, ' '); if(!/CFA ?1,000/.test(t) || !t.includes('TVA (18%)') || !/CFA ?180/.test(t)) throw new Error(t.slice(0, 400));
    const a = await page.textContent('#companyAddress'); if(!a.startsWith('Lomé branch')) throw new Error(a);
    const lbl = await page.$$eval('th', t => t.map(x => x.textContent).join('|')); if(lbl.includes('₦')) throw new Error('naira label ' + lbl.slice(0, 200));
  });
  await step('no Robotik Fix branding or naira on main screens (apart from the copyright notice and credit)', async () => {
    const seen = [];
    for(const tab of ['home', 'doc', 'quick', 'search', 'crm', 'stock', 'book', 'workshop', 'money', 'fleet', 'sync']){ await page.evaluate(t => showTab(t), tab); await page.waitForTimeout(300);
      const txt = (await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.offsetParent && e.children.length === 0).map(e => e.textContent).join(' '))).replace(/Powered by Robotik Fix/g, '').replace(/© 2026 Robotik Fix Automobile Services Ltd\. All rights reserved\./g, '').replace(/Robotik Fix Automobile Services Ltd · 142 Lekki-Epe Expressway, Ikate, Lekki, Lagos · WhatsApp 0803 251 6258/g, '').replace(/written permission from Robotik Fix/g, '');   // v9.9.1: the copyright notice and credit are deliberate
      const m = txt.match(/.{0,40}(Robotik Fix|ROBOTIK FIX|₦).{0,40}/); if(m) seen.push(tab + ': ' + m[0]); }
    if(seen.length) throw new Error(seen.join(' || '));
  });
  await step('quick invoice uses branch tax', async () => {
    await page.evaluate(() => { showTab('home'); RF.newQuick('lube'); }); await page.waitForTimeout(400);
    const t = await page.textContent('#view-quick'); if(!t.includes('TVA (18%)')) throw new Error(t.slice(0, 300));
  });
  await step('data kept separate from the Robotik Fix app on the same address', async () => {
    const k = await page.evaluate(() => Object.keys(localStorage).filter(x => !x.startsWith('garage:') && !x.startsWith('partner:')).filter(x => x.startsWith('rf')).length); if(k) throw new Error(k + ' keys outside garage:');
  });
  if(errors.length) console.log(errors.length + ' FAILED', errors); else console.log('NO ERRORS');
  await browser.close();
})();
