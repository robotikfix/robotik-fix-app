// CRM: customers from documents, profile, notes, follow-ups, pipeline, win-back with opt-out.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','1'); sessionStorage.setItem('rf_start','home'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
  await page.addInitScript(() => { window.open = (u) => { window.__opened = (window.__opened || []).concat([u]); return {}; }; });
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(300); };
  const t0 = new Date().toISOString().slice(0, 10), old = new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10);
  await page.evaluate(([d, o]) => setDocsLocal([
    {id:'i1', type:'INVOICE', docNo:'INV-1', date:d, status:'Part-paid', custName:'Maersk Nigeria Limited', custPhone:'08033078402', vehReg:'AKD 602 JE', vehMakeModel:'Mitsubishi Pajero Sport', companyIdx:1, grand:250000, paymentsReceived:100000, paymentEntries:[{id:'p', amount:100000, method:'Cash'}], savedAt:d + 'T08:00:00Z'},
    {id:'j1', type:'JOB CARD', docNo:'JC-1', date:o, status:'Approved', custName:'MAERSK NIGERIA LTD', custPhone:'08033078402', vehReg:'lsr 495 ht', vehMakeModel:'Pajero', companyIdx:1, grand:0, savedAt:o + 'T08:00:00Z'},
    {id:'i2', type:'INVOICE', docNo:'INV-2', date:o, status:'Paid', custName:'Mrs Bisi Ade', custPhone:'08055550000', vehReg:'LND 1 AA', vehMakeModel:'Toyota Camry', companyIdx:1, grand:80000, paymentsReceived:80000, savedAt:o + 'T08:00:00Z'},
    {id:'i3', type:'INVOICE', docNo:'INV-3', date:o, status:'Paid', custName:'Mr Opted Out', custPhone:'08066660000', vehReg:'KJA 2 BB', companyIdx:1, grand:50000, paymentsReceived:50000, savedAt:o + 'T08:00:00Z'}]), [t0, old]);
  await page.reload(); await page.waitForTimeout(800);
  await step('Customers tab lists merged customers with money', async () => {
    await page.evaluate(() => { RF.Store.put('consent', {id:'cons_2348066660000', phone:'2348066660000', status:'opted-out'}); showTab('crm'); }); await page.waitForTimeout(400);
    const t = await page.textContent('#view-crm'); if(!/Customers\s*3/.test(t)) throw new Error(t.slice(0, 300));
    const ix = await page.evaluate(() => { const m = RF.crmIndex(); const x = m.get(RF.crmKey('Maersk Nigeria Limited')); return [m.size, x.jobs, x.vehicles.size, x.owed, x.spent]; }); if(ix.join() !== '3,2,2,150000,250000') throw new Error(ix.join());
  });
  await step('search by plate finds customer', async () => { await page.fill('#crmQ', 'LND 1'); await page.waitForTimeout(600); const t = await page.textContent('#view-crm'); if(!t.includes('Mrs Bisi Ade') || t.includes('Maersk')) throw new Error(t.slice(0, 400)); await page.fill('#crmQ', ''); await page.waitForTimeout(600); });
  await step('profile shows KPIs, vehicles, history; edit tags', async () => {
    await page.locator('[data-crmopen]', {hasText:'Maersk'}).first().click(); await page.waitForTimeout(300);
    let t = await page.textContent('#view-crm'); if(!/Owed to us\s*₦150,000/.test(t) || !t.includes('AKD 602 JE') || !t.includes('LSR 495 HT') || !t.includes('INVOICE INV-1')) throw new Error(t.slice(0, 600));
    await c('#crmEdit'); await page.fill('#rfF_4', 'fleet, vip'); await c('#rfMs'); t = await page.textContent('#view-crm'); if(!t.includes('Fleet') || !t.includes('VIP')) throw new Error('tags');
  });
  await step('note and follow-up appear; done with next date', async () => {
    await c('#crmNote'); await page.fill('#rfF_0', 'Wants quote for 10 Hilux brake jobs'); await c('#rfMs');
    await c('#crmTask'); await page.fill('#rfF_1', 'Call about brake quote'); await page.fill('#rfF_3', new Date(Date.now() - 864e5).toISOString().slice(0, 10)); await c('#rfMs');
    let t = await page.textContent('#view-crm'); if(!t.includes('Wants quote for 10 Hilux') || !t.includes('Overdue')) throw new Error(t.slice(0, 800));
    if(await page.evaluate(() => RF.crmDueCount()) !== 1) throw new Error('due count');
    await c('[data-crmdone]'); await page.fill('#rfF_0', 'Quote sent'); await page.fill('#rfF_1', new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)); await c('#rfMs');
    const r = await page.evaluate(() => RF.Store.list('crmtask').map(x => [x.done, x.outcome || ''])); if(r.length !== 2 || !r.some(x => x[0] && x[1] === 'Quote sent')) throw new Error(JSON.stringify(r));
  });
  await step('pipeline: new deal, move to next stage, totals', async () => {
    await c('[data-seg=crm][data-k=pipe]'); await c('#crmDealNew'); await page.fill('#rfF_0', 'NELRETI 50 tipper trucks'); await page.fill('#rfF_1', 'NELRETI Industrial Services'); await page.fill('#rfF_3', '12000000'); await c('#rfMs');
    let t = await page.textContent('#view-crm'); if(!/Open pipeline value\s*₦12,000,000/.test(t)) throw new Error(t.slice(0, 400));
    await c('[data-crmnext]'); const s = await page.evaluate(() => RF.Store.list('deal')[0].stage); if(s !== 'Contacted') throw new Error(s);
  });
  await step('win-back: lapsed customers, opt-out excluded, send logs note', async () => {
    await c('[data-seg=crm][data-k=wb]'); let t = await page.textContent('#view-crm');
    if(!t.includes('Mrs Bisi Ade') || t.includes('Mr Opted Out ·') || !/1 left out because they opted out/.test(t)) throw new Error(t.slice(0, 700));
    await c('[data-crmwb]'); const u = await page.evaluate(() => window.__opened || []); if(!u.length || !/wa\.me\/2348055550000/.test(u[0]) || !/Mrs%20Bisi%20Ade/.test(u[0])) throw new Error(JSON.stringify(u));
    await page.waitForTimeout(500); t = await page.textContent('#view-crm'); if(!t.includes('sent today')) throw new Error('not marked');
    await page.selectOption('#crmWbMode', 'owed'); await page.waitForTimeout(300); t = await page.textContent('#view-crm'); if(!t.includes('Maersk') || t.includes('Mrs Bisi Ade')) throw new Error('owed ' + t.slice(0, 400));
  });
  await step('home tiles: CRM tiles and follow-up badge', async () => { await page.evaluate(() => showTab('home')); await page.waitForTimeout(300); const t = await page.textContent('#view-home'); if(!t.includes('Customers (CRM)') || !t.includes('Sales Pipeline') || !t.includes('Win-back')) throw new Error(t.slice(0, 300)); });
  await step('new job card from profile is prefilled', async () => {
    await page.evaluate(() => showTab('crm')); await c('[data-seg=crm][data-k=cust]'); await page.locator('[data-crmopen]', {hasText:'Bisi'}).first().click(); await page.waitForTimeout(300);
    await c('#crmJob'); await page.waitForTimeout(500); const v = await page.evaluate(() => [docType.value, custName.value, custPhone.value]); if(v.join('|') !== 'JOB CARD|Mrs Bisi Ade|08055550000') throw new Error(v.join('|'));
  });
  if(errors.length) console.log(errors.length + ' FAILED', errors); else console.log('NO ERRORS');
  await browser.close();
})();
