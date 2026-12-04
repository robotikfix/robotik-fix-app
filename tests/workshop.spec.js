const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(300); };
  const save = async () => { await c('#rfMs'); await page.waitForTimeout(300); };
  const iso = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  await page.evaluate(({a, b}) => {
    const D = o => Object.assign({id:'doc_' + Math.random().toString(36).slice(2), status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString()}, o);
    setDocsLocal([
      D({id:'inv1', type:'INVOICE', docNo:'INV-2026-101', date:a, custName:'Mrs Bisi', custPhone:'0802', vehReg:'LSD 123 AB', jcTech:'Tunde', parts:[{qty:1, desc:'Brake pads Camry', price:30000}], labour:[{qty:1, desc:'Brake service', price:20000}], grand:50000, subtotal:50000}),
      D({id:'inv2', type:'INVOICE', docNo:'INV-2026-090', date:b, custName:'Dangote Logistics', custPhone:'0803', vehReg:'APP1', labour:[{qty:1, desc:'Fleet tyre service', price:40000}], grand:40000})
    ]);
    RF.Store.put('worker', {id:'w1', name:'Tunde', role:'Mechanic', payType:'Weekly + per job', weekly:20000, jobPct:30, phone:'0801', active:true});
    RF.Store.put('worker', {id:'w2', name:'Sola', role:'Apprentice', payType:'Weekly', weekly:5000, active:true});
  }, {a:iso(-Math.min(5, new Date().getDate() - 1)), b:iso(-40)});
  await page.reload(); await page.waitForTimeout(800);
  await step('job costs card on invoice + part bought on credit', async () => {
    await page.evaluate(() => loadDoc('inv1')); await page.waitForTimeout(600);
    if(!(await page.$('#rfWsDoc #rfJpAdd'))) throw new Error('no card');
    await c('#rfJpAdd');
    await page.fill('#rfF_0', 'Brake pads Camry'); await page.fill('#rfF_1', 'Ladipo Auto'); await page.fill('#rfF_3', '1'); await page.fill('#rfF_4', '20000');
    await page.selectOption('#rfF_6', 'Credit — owe the supplier'); await page.uncheck('#rfF_7'); await save(); await page.waitForTimeout(300);
    const t = await page.textContent('#rfWsDoc'); if(!/Profit on this job\s*₦30,000/.test(t)) throw new Error(t.slice(-300));
  });
  await step('mechanic pay auto 30% of labour', async () => {
    await c('#rfJpPay'); const v = await page.inputValue('#rfF_3'); if(v !== '6000') throw new Error('amount ' + v);
    await save(); await page.waitForTimeout(300);
    const t = await page.textContent('#rfWsDoc'); if(!/Profit on this job\s*₦24,000/.test(t)) throw new Error(t.slice(-300));
  });
  await page.screenshot({path:__dirname + '/shots/ws-doc.png', fullPage:true});
  await step('warranty line on invoice', async () => { const t = await page.textContent('#rfWarrantyNote'); if(!t.includes('30 days')) throw new Error(t); });
  await step('profit per job tab', async () => {
    await c('#rfTab_workshop'); const t = await page.textContent('#view-workshop'); if(!t.includes('INV-2026-101') || !t.includes('₦24,000')) throw new Error(t.slice(0, 400));
  });
  await page.screenshot({path:__dirname + '/shots/ws-jobs.png', fullPage:true});
  await step('P&L includes job parts', async () => { const p = await page.evaluate(() => { const t = new Date(); const f = t.toISOString().slice(0, 8) + '01'; return RF.Store && window.RF.jobCosts(RF.Store.get('doc', 'inv1')); }); if(p.jp !== 20000 || p.pay !== 6000) throw new Error(JSON.stringify(p)); });
  await step('supplier owes then paid', async () => {
    await c('[data-seg=workshop][data-k=sup]'); let t = await page.textContent('#view-workshop'); if(!t.includes('owe ₦20,000')) throw new Error(t.slice(0, 400));
    await c('[data-sup="Ladipo Auto"]'); await c('#slPay'); await save(); await page.waitForTimeout(300);
    t = await page.textContent('#view-workshop'); if(t.includes('owe ₦20,000')) throw new Error('still owed');
    const e = await page.evaluate(() => RF.Store.list('expense').filter(x => x.payee === 'Ladipo Auto').length); if(e !== 1) throw new Error('expense ' + e);
  });
  await step('pay sheet with advance', async () => {
    await c('[data-seg=workshop][data-k=pay]');
    await page.evaluate(() => RF.Store.put('staffpay', {workerId:'w1', workerName:'Tunde', type:'advance', amount:5000, date:new Date().toISOString().slice(0, 10)}));
    await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=pay]');
    const s = await page.evaluate(() => { const w = RF.Store.get('worker', 'w1'); const d = new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7); const ws = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); return RF.paySheet(w, ws); });
    const jobInWeek = s.jobs === 6000; if(s.net !== 20000 + (jobInWeek ? 6000 : 0) - 5000) throw new Error(JSON.stringify(s));
    await c('[data-pay=w1]'); await save(); await page.waitForTimeout(300);
    const t = await page.textContent('#view-workshop'); if(!t.includes('paid')) throw new Error('not paid');
  });
  await page.screenshot({path:__dirname + '/shots/ws-pay.png', fullPage:true});
  await step('people + entries sub-tabs', async () => { await c('#view-workshop [data-seg=wspay][data-k=people]'); let t = await page.textContent('#view-workshop'); if(!t.includes('Sola')) throw new Error('people'); await c('#view-workshop [data-seg=wspay][data-k=entries]'); t = await page.textContent('#view-workshop'); if(!t.includes('Advance')) throw new Error('entries'); });
  await step('tools: add, check out overdue, return', async () => {
    await c('[data-seg=workshop][data-k=tools]'); await c('#asAdd'); await page.fill('#rfF_0', 'Launch X431 scanner'); await save();
    await c('[data-tout]'); await page.fill('#rfF_0', 'Tunde'); await page.fill('#rfF_1', '2020-01-01'); await save();
    let t = await page.textContent('#view-workshop'); if(!t.includes('With Tunde') || !t.includes('Tools (1)')) throw new Error(t.slice(0, 500));
    if(!(await page.$('#view-workshop .rf-badge.red'))) throw new Error('not red');
    await c('[data-tin]'); await page.waitForTimeout(300); t = await page.textContent('#view-workshop'); if(t.includes('With Tunde')) throw new Error('return');
  });
  await step('towing price from km', async () => {
    await c('[data-seg=workshop][data-k=tow]'); await c('#wsTowAdd');
    await page.fill('#rfF_2', 'Mr Ade'); await page.fill('#rfF_4', 'KJA 1'); await page.fill('#rfF_6', 'Ajah'); await page.fill('#rfF_8', '10'); await page.fill('#rfF_14', '8000'); await save();
    const t = await page.textContent('#view-workshop'); if(!t.includes('₦20,000')) throw new Error(t.slice(0, 500));
  });
  await page.screenshot({path:__dirname + '/shots/ws-tow.png', fullPage:true});
  await step('corporate account over limit + banner on job card', async () => {
    await c('[data-seg=workshop][data-k=corp]'); await c('#wsCorpAdd'); await page.fill('#rfF_0', 'Dangote Logistics'); await page.fill('#rfF_6', '30000'); await save();
    let t = await page.textContent('#view-workshop'); if(!t.includes('over limit') || !t.includes('overdue')) throw new Error(t.slice(0, 500));
    await page.evaluate(() => { window.__html = ''; window.open = () => ({document:{write:s => window.__html += s, close(){}}}); });
    await c('[data-cst]'); const h = await page.evaluate(() => window.__html); if(!h.includes('Balance due') || !h.includes('INV-2026-090')) throw new Error('statement');
    await c('[data-cnew]'); await c('#confirmOk'); await page.waitForTimeout(800);
    t = await page.textContent('#rfWsInfo'); if(!t.includes('OVER LIMIT')) throw new Error('banner: ' + t);
  });
  await step('comeback banner + record', async () => {
    await page.fill('#vehReg', 'LSD123AB'); await page.dispatchEvent('#vehReg', 'change'); await page.waitForTimeout(800);
    let t = await page.textContent('#rfWsInfo'); if(!t.includes('INV-2026-101')) throw new Error(t);
    await c('#rfCbNew'); await page.fill('#rfF_3', 'Brakes squealing again'); await save(); await page.waitForTimeout(700);
    t = await page.textContent('#rfWsInfo'); if(!t.includes('Comeback')) throw new Error(t);
    await c('#rfTab_workshop'); await c('[data-seg=workshop][data-k=come]'); t = await page.textContent('#view-workshop'); if(!t.includes('Brakes squealing') || !t.includes('Tunde')) throw new Error(t.slice(0, 500));
  });
  await page.screenshot({path:__dirname + '/shots/ws-come.png', fullPage:true});
  await step('stock item markup fills selling price', async () => { const sp = await page.evaluate(() => RF.Store.put('item', {name:'Oil filter', costPrice:10000, sellPrice:''}).sellPrice); if(sp !== 12000) throw new Error(sp); });
  await step('convert job card → invoice links job parts', async () => {
    await page.evaluate(() => { document.getElementById('vehKm').value = '1000'; document.getElementById('jcFuel').selectedIndex = 2; document.getElementById('jcComplaint').value = 'x'; if(!document.getElementById('jcTech').value) document.getElementById('jcTech').value = 'Tunde'; RF.markReceived('Test'); saveRecord(); }); await page.waitForTimeout(800);
    const jc = await page.evaluate(() => document.getElementById('docNo').dataset.savedId);
    await page.evaluate(() => { RF.Store.put('jobpart', {docId:document.getElementById('docNo').dataset.savedId, desc:'Disc', qty:1, cost:5000, pay:'Cash'}); convertTo('INVOICE'); }); await page.waitForTimeout(300);
    await page.evaluate(() => saveRecord()); await page.waitForTimeout(800);
    const r = await page.evaluate(jc => { const id = document.getElementById('docNo').dataset.savedId; return {id, jc, jp:RF.jobCosts(RF.Store.get('doc', id)).jp}; }, jc);
    if(r.id === r.jc || r.jp !== 5000) throw new Error(JSON.stringify(r));
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
