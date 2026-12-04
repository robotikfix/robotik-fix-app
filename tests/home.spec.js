const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2});
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(350); };
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(1000);
  await page.screenshot({path:__dirname + '/shots/home-landing.png'});
  await step('landing shows 2 companies', async () => { const n = await page.$$eval('#rfLanding.on .lc', x => x.map(e => e.textContent)); if(n.length !== 2 || !n[1].toUpperCase().includes('LIMITED') || !n[1].includes('Wema')) throw new Error(JSON.stringify(n)); });
  await step('pick Limited → home + doc company', async () => {
    await c('[data-lco="1"]'); if(await page.$('#rfLanding.on')) throw new Error('still open');
    const t = await page.textContent('.rf-home-hd'); if(!t.toUpperCase().includes('LIMITED')) throw new Error(t);
    const v = await page.inputValue('#companySelect'); if(v !== '1') throw new Error('select ' + v);
    if((await page.$$('.rf-tile')).length < 30) throw new Error('tiles');
  });
  await page.screenshot({path:__dirname + '/shots/home.png', fullPage:true});
  await step('Invoice tile opens new invoice for Limited', async () => {
    await page.click('.rf-tile:has-text("Invoice")'); await page.waitForTimeout(500);
    if(await page.inputValue('#docType') !== 'INVOICE') throw new Error('type'); if(await page.inputValue('#companySelect') !== '1') throw new Error('co');
  });
  await step('Quick Brake tile uses company', async () => { await c('#rfTab_home'); await page.click('.rf-tile:has-text("Brake Disc")'); await page.waitForTimeout(400); if(await page.inputValue('#qCo') !== '1') throw new Error('qCo'); });
  await step('Money chip + Cash Book tile', async () => { await c('#rfTab_home'); await c('[data-hg=money]'); await page.click('.rf-tile:has-text("Cash Book")'); await page.waitForTimeout(500); const t = await page.textContent('#view-money'); if(!t.includes('CASH BOOK')) throw new Error('cashbook'); });
  await step('Tools + Diagnostic tiles', async () => { await c('#rfTab_home'); await c('[data-hg=all]'); await page.click('.rf-tile:has-text("Tools, Equipment")'); await page.waitForTimeout(400); if(!(await page.textContent('#view-assets')).includes('TOOLS, EQUIPMENT')) throw new Error('tools');
    await c('#rfTab_home'); await page.click('.rf-tile:has-text("Diagnostic Report")'); await page.waitForTimeout(500); if(await page.inputValue('#docType') !== 'DIAGNOSTIC REPORT') throw new Error('diag'); });
  await step('switch company', async () => { await c('#rfTab_home'); await c('#rfHomeSwitch'); await c('[data-lco="0"]'); const t = await page.textContent('.rf-home-hd'); if(t.toUpperCase().includes('LIMITED')) throw new Error(t); });
  await step('reload keeps choice in session', async () => { await page.reload(); await page.waitForTimeout(900); if(await page.$('#rfLanding.on')) throw new Error('landing again'); });
  // partner edition
  const pp = await ctx.newPage(); pp.on('pageerror', e => errors.push('partner pageerror: ' + e.message));
  await pp.goto('http://localhost:8080/partner/index.html'); await pp.waitForTimeout(1000);
  await step('partner home tiles', async () => { const n = await pp.$$eval('.rf-tile .lb', x => x.map(e => e.textContent)); if(!n.includes('Send to Robotik Fix') || !n.includes('Lube Service') || !n.includes('Cash Book') || n.includes('Fleet Tyres') || n.includes('Time Clock') || n.includes('Partner Orders')) throw new Error(JSON.stringify(n)); });
  await pp.screenshot({path:__dirname + '/shots/home-partner.png', fullPage:true});
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
