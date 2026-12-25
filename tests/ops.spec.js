const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2});
  await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|version\.json/i.test(m.text())) errors.push('console: ' + m.text()); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g,' ').slice(0,300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(350); };
  const iso = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(900);
  await page.evaluate(({a}) => {
    const D = o => Object.assign({id:'doc_' + Math.random().toString(36).slice(2), status:'Draft', parts:[], labour:[], vat:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString()}, o);
    setDocsLocal([ D({id:'jc1', type:'JOB CARD', docNo:'JC-2026-001', date:a, custName:'Mr Ade', custPhone:'0803', vehReg:'KJA 1', vehMakeModel:'Toyota Camry', jcTech:'Tunde'}),
                   D({id:'jc2', type:'JOB CARD', docNo:'JC-2026-002', date:a, custName:'Mrs Bisi', vehReg:'LSD 2', vehMakeModel:'Lexus RX'}),
                   D({id:'inv9', type:'INVOICE', docNo:'INV-2026-009', date:a, custName:'Mr Ade', grand:50000, paymentEntries:[{id:'p9', date:a, amount:20000, method:'Cash'}]}) ]);
    RF.Store.put('item', {name:'Brake pads', costPrice:1000, sellPrice:2000, openingQty:0, reorderLevel:2});
  }, {a:iso(0)});
  await page.reload(); await page.waitForTimeout(900);
  await step('job status card on job card', async () => {
    await page.evaluate(() => loadDoc('jc1')); await page.evaluate(() => showTab('doc')); await page.waitForTimeout(500);
    if(!(await page.isVisible('#rfJobTrack'))) throw new Error('hidden');
    await c('#rfJobTrack [data-stg="In progress"]'); await page.fill('#jtDue', '2020-01-01'); await page.dispatchEvent('#jtDue', 'change'); await page.waitForTimeout(400);
    const t = await page.textContent('#rfJobTrack'); if(!t.includes('overdue') || !t.includes('Stage → In progress')) throw new Error(t.slice(0, 300));
  });
  await page.screenshot({path:__dirname + '/shots/ops-jobstatus.png'});
  await step('job board groups + next stage', async () => {
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(400); await c('[data-seg=workshop][data-k=board]');
    let t = await page.textContent('#view-workshop'); if(!t.includes('In progress (1)') || !t.includes('Received (1)') || !t.includes('overdue')) throw new Error(t.slice(0, 400));
    await c('[data-bnx="jc1"]'); t = await page.textContent('#view-workshop'); if(!t.includes('Quality check (1)')) throw new Error('next');
  });
  await page.screenshot({path:__dirname + '/shots/ops-board.png', fullPage:true});
  await step('dashboard figures + alerts', async () => {
    await page.click('[data-seg=workshop][data-k=dash]'); await page.waitForTimeout(700);
    const t = await page.textContent('#view-workshop'); if(!t.includes('₦50,000') || !t.includes('₦20,000') || !t.includes('Stock at or below reorder')) throw new Error(t.slice(0, 500));
  });
  await page.screenshot({path:__dirname + '/shots/ops-dash.png', fullPage:true});
  await step('change log (local)', async () => {
    await page.evaluate(() => showTab('system')); await page.waitForTimeout(400);
    await page.click('[data-seg=system][data-k=log]'); await page.waitForTimeout(500);
    const t = await page.textContent('#view-system'); if(!t.includes('Brake pads') || !t.includes('jobtrack')) throw new Error(t.slice(0, 400));
  });
  await step('error log captures errors', async () => {
    await page.evaluate(() => toast('Test failure message', true)); await page.click('[data-seg=system][data-k=errors]'); await page.waitForTimeout(500);
    const t = await page.textContent('#view-system'); if(!t.includes('Test failure message') || !t.includes(await page.evaluate(() => RF.version))) throw new Error(t.slice(0, 300));
  });
  await step('double-tap save makes one document', async () => {
    await page.evaluate(() => showTab('doc'));
    await page.evaluate(() => { newDocument(); }); await page.waitForTimeout(300);
    if(await page.isVisible('#confirmOk')) await c('#confirmOk');
    await page.fill('#custName', 'Double Tap'); await page.evaluate(() => { const t = document.getElementById('docType').value; if(t === 'JOB CARD'){ document.getElementById('vehKm').value = '1000'; document.getElementById('jcFuel').selectedIndex = 2; document.getElementById('jcComplaint').value = 'x'; document.getElementById('jcTech').value = 'Tunde'; RF.markReceived('Test'); } }); const n0 = await page.evaluate(() => getDocsLocal().length);
    await page.evaluate(() => { saveRecord(); saveRecord(); }); await page.waitForTimeout(900);
    const n1 = await page.evaluate(() => getDocsLocal().filter(d => d.custName === 'Double Tap').length); if(n1 !== 1) throw new Error('docs ' + n1);
  });
  await step('update banner from version.json', async () => {
    await page.route('**/version.json*', r => r.fulfill({status:200, contentType:'application/json', body:'{"version":"11.10","notes":"test"}'}));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(800);
    if(!(await page.isVisible('.rf-update'))) throw new Error('no banner');
  });
  await step('home tiles incl. dashboard/board/log', async () => { await page.evaluate(() => showTab('home')); const n = await page.$$eval('.rf-tile .lb', x => x.map(e => e.textContent)); if(!n.includes('Dashboard') || !n.includes('Job Board') || !n.includes('Change Log & Sync')) throw new Error(JSON.stringify(n)); });
  const pp = await ctx.newPage(); pp.on('pageerror', e => errors.push('partner: ' + e.message));
  await step('partner code from invite link', async () => {
    await pp.goto('http://localhost:8080/partner/index.html?k=RF-ABCD2345'); await pp.waitForTimeout(900);
    if(pp.url().includes('?k=')) throw new Error('url not cleaned');
    // slow network: hold the trade-price download back; the code banner must not wait for it
    await pp.route(/rf_public\?select=value,updated_at&key=eq\.trade_prices/, async r => { await new Promise(z => setTimeout(z, 6000)); r.abort().catch(() => {}); });
    await pp.evaluate(() => showTab('send'));
    await pp.waitForFunction(() => /RF-ABCD2345/.test((document.getElementById('view-send') || {}).textContent || ''), null, {timeout:1500})
      .catch(async () => { throw new Error('code banner missing: ' + (await pp.textContent('#view-send')).slice(0, 300)); });
    await pp.unroute(/trade_prices/);
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
