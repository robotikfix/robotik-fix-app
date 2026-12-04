const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2, acceptDownloads:true}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  await page.evaluate(() => {
    const D = (o) => Object.assign({id:'doc_' + Math.random().toString(36).slice(2), status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString()}, o);
    setDocsLocal([
      D({type:'INVOICE', docNo:'INV-2026-001', date:'2026-11-07', custName:'Mrs Bisi', custPhone:'0802', vehReg:'LSD1', parts:[{qty:2, desc:'Michelin 205/55R16', price:85000}], labour:[{qty:1, desc:'3D wheel alignment', price:15000}], grand:185000,
        paymentEntries:[{id:'p1', date:'2026-11-07', amount:100000, method:'Cash'}, {id:'p2', date:'2026-11-07', amount:85000, method:'Bank transfer'}], status:'Paid'}),
      D({type:'INVOICE', docNo:'INV-2026-002', date:'2026-11-03', companyIdx:1, custName:'Mama Tunde Motors', custPhone:'0805', labour:[{qty:2, desc:'Disc resurfacing (per pair)', price:7000}, {qty:1, desc:'Pickup & delivery (dispatch)', price:2000}], grand:16000,
        paymentEntries:[{id:'p3', date:'2026-11-04', amount:16000, method:'Bank transfer'}], status:'Paid', quick:{tpl:'brake'}}),
      D({type:'INVOICE', docNo:'INV-2026-000', date:'2026-10-15', custName:'Dangote Logistics', custPhone:'0803', vehReg:'APP1', labour:[{qty:1, desc:'Fleet tyre service', price:50000}], grand:50000}),
      D({type:'QUOTATION', docNo:'QT-2026-001', date:'2026-11-07', custName:'Mr Ade', grand:30000}),
      D({type:'JOB CARD', docNo:'JC-2026-001', date:'2026-11-07', custName:'Mrs Bisi', custPhone:'0802', vehReg:'LSD1'})
    ]);
    RF.Store.put('expense', {date:'2026-11-07', cat:'Diesel / fuel (generator)', amount:45000, method:'Cash', company:'0'});
    RF.Store.put('expense', {date:'2026-11-05', cat:'Salaries & wages', amount:200000, method:'Transfer', company:'0'});
    RF.Store.put('income', {date:'2026-11-06', cat:'Scrap / old parts sold', amount:5000, method:'Cash', company:'0'});
    RF.Store.put('transfer', {date:'2026-11-07', from:'cash', to:'bank0', amount:50000, note:'Cash deposit'});
  });
  const kpis = () => page.$$eval('#rfBooks .rf-kpi', k => Object.fromEntries(k.map(x => [x.querySelector('.l').textContent, x.querySelector('.v').textContent])));
  await step('daily report (7 Nov)', async () => {
    await c('#rfTab_money'); await page.waitForTimeout(300);
    await page.fill('#bkDate', '2026-11-07'); await page.dispatchEvent('#bkDate', 'change'); await page.waitForTimeout(300);
    const k = await kpis();
    if(k['Sales invoiced (excl. VAT)'] !== '₦185,000.00' || k['Money in'] !== '₦185,000.00' || k['Money out'] !== '₦45,000.00') throw new Error(JSON.stringify(k));
    const t = await page.textContent('#rfBooks'); if(!/Job cards opened\s*1/.test(t.replace(/\s+/g, ' ')) && !t.includes('Job cards opened')) throw new Error('activity');
  });
  await page.screenshot({path:__dirname + '/shots/bk-daily.png', fullPage:true});
  await step('weekly report', async () => {
    await c('[data-bk=weekly]'); const k = await kpis();
    if(k['Sales invoiced (excl. VAT)'] !== '₦201,000.00' || k['Money in'] !== '₦206,000.00' || k['Money out'] !== '₦245,000.00') throw new Error(JSON.stringify(k));
    if(!(await page.$('#rfBooks svg rect'))) throw new Error('no chart');
  });
  await page.screenshot({path:__dirname + '/shots/bk-weekly.png', fullPage:true});
  await step('monthly + owed', async () => { await c('[data-bk=monthly]'); const k = await kpis(); if(k['Sales invoiced (excl. VAT)'] !== '₦201,000.00' || k['Owed to us (end of period)'] !== '₦50,000.00') throw new Error(JSON.stringify(k)); });
  await step('quarterly + annual', async () => {
    await c('[data-bk=quarterly]'); let k = await kpis(); if(k['Sales invoiced (excl. VAT)'] !== '₦251,000.00') throw new Error(JSON.stringify(k));
    await c('[data-bk=annual]'); k = await kpis(); if(k['Sales invoiced (excl. VAT)'] !== '₦251,000.00') throw new Error(JSON.stringify(k));
    const t = await page.textContent('#rfBooks'); if(!t.includes('Year 2026')) throw new Error('label');
  });
  await step('company filter (Limited, weekly)', async () => {
    await c('[data-bk=weekly]'); await page.selectOption('#bkCo', '1'); await page.waitForTimeout(300);
    const k = await kpis(); if(k['Sales invoiced (excl. VAT)'] !== '₦16,000.00' || k['Money in'] !== '₦16,000.00') throw new Error(JSON.stringify(k));
    await page.selectOption('#bkCo', 'all'); await page.waitForTimeout(300);
  });
  await step('prev arrow → previous week', async () => { await c('#bkPrev'); const t = await page.textContent('#rfBooks'); if(!t.includes('26 Oct 2026')) throw new Error(t.slice(0, 200)); await c('#bkNow'); });
  await step('print + WhatsApp summary + CSV', async () => {
    let html = ''; await page.exposeFunction('__cap', h => html = h);
    await page.evaluate(() => { window.__opened = []; window.open = u => { if(u) { window.__opened.push(u); return {}; } let b = ''; return {document:{write:s => b += s, close:() => window.__cap(b)}}; }; });
    await page.fill('#bkDate', '2026-11-07'); await page.dispatchEvent('#bkDate', 'change'); await page.waitForTimeout(300);
    await c('#bkPrint'); await page.waitForTimeout(400); if(!html.includes('Activity report') || !html.includes('<svg')) throw new Error('print');
    const pv = await ctx.newPage(); await pv.setViewportSize({width:794, height:1123}); await pv.setContent(html.replace(/<script>[\s\S]*?<\/script>/, '')); await pv.screenshot({path:__dirname + '/shots/bk-print.png', fullPage:true}); await pv.close();
    await c('#bkWa'); const u = await page.evaluate(() => decodeURIComponent(window.__opened.pop() || '')); if(!u.includes('Money in: ₦206,000.00')) throw new Error(u.slice(0, 300));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bkCsv')]); const p = await dl.path(); const txt = require('fs').readFileSync(p, 'utf8'); if(!txt.includes('Net profit')) throw new Error('csv');
  });
  await step('cash book balances', async () => {
    await c('[data-seg=money][data-k=cashbook]'); await page.waitForTimeout(300);
    const rows = await page.$$eval('#rfBooks table:first-of-type tr', r => r.slice(1).map(x => [...x.children].map(td => td.textContent)));
    const m = Object.fromEntries(rows.map(r => [r[0].split(' ')[0] + (r[0].includes('Wema') ? 'W' : ''), r[4]]));
    if(m['Cash'] !== '₦10,000.00' || m['First'] !== '-₦65,000.00' && m['First'] !== '₦-65,000.00' || m['WemaW'] !== '₦16,000.00') throw new Error(JSON.stringify(m));
  });
  await step('opening balance + other money in via screens', async () => {
    await c('#cbAc'); await page.fill('[data-ao="1"]', '500000'); await page.fill('[data-ad="1"]', '2026-11-01'); await c('#acS');
    await c('#cbIn'); await page.fill('#rfF_0', '2026-11-07'); await page.fill('#rfF_1', '20000'); await page.selectOption('#rfF_4', 'Cash'); await c('#rfMs'); await page.waitForTimeout(300);
    const rows = await page.$$eval('#rfBooks table:first-of-type tr', r => r.slice(1).map(x => [...x.children].map(td => td.textContent)));
    const first = rows.find(r => r[0].startsWith('First')), cash = rows.find(r => r[0].startsWith('Cash'));
    if(first[4] !== '₦435,000.00' || cash[4] !== '₦30,000.00') throw new Error(JSON.stringify([first, cash]));
  });
  await page.screenshot({path:__dirname + '/shots/bk-cashbook.png', fullPage:true});
  await step('expense form has company + account', async () => { await c('#cbOut'); const n = await page.$$eval('#rfModal label', l => l.map(x => x.textContent).join('|')); if(!n.includes('Company') || !n.includes('Paid from')) throw new Error(n); await c('#rfMc'); });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close();
})();
