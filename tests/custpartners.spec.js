// v11.0 CUSTOMERS AND PARTNERS: insurance claims (split, insurer payment through the invoice, statement), corporate
// retainers (usage and SLA), outsourcing to partner garages (status, rating, cost in job profit).
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:1280, height:900}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|version\.json|Content Security Policy/i.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  const URL = process.env.RF_URL || 'http://localhost:8080/index.html';
  await page.goto(URL); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  await page.evaluate(() => {
    const t = new Date().toLocaleDateString('en-CA'), iso = h => new Date(Date.now() - h * 3600e3).toISOString();
    const D = o => Object.assign({status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString(), date:t}, o);
    setDocsLocal([
      D({id:'jc1', type:'JOB CARD', docNo:'JC-111', custName:'Mrs Ngozi', vehReg:'ACC 111 AA', vehMakeModel:'Toyota Corolla'}),
      D({id:'inv1', type:'INVOICE', docNo:'INV-111', custName:'Mrs Ngozi', vehReg:'ACC 111 AA', labour:[{qty:1, desc:'Panel repair and spray', price:500000}], grand:500000}),
      D({id:'jc2', type:'JOB CARD', docNo:'JC-112', custName:'Dangote Fleet', vehReg:'DGT 1 AB'}),
      D({id:'inv2', type:'INVOICE', docNo:'INV-112', custName:'Dangote Fleet', vehReg:'DGT 1 AB', labour:[{qty:2, desc:'Wheel alignment', price:15000}, {qty:1, desc:'Brake inspection', price:5000}], grand:35000}),
      D({id:'jc3', type:'JOB CARD', docNo:'JC-113', custName:'Dangote Fleet', vehReg:'DGT 2 AB'}),
      D({id:'inv3', type:'INVOICE', docNo:'INV-113', custName:'Dangote Fleet', vehReg:'DGT 2 AB', labour:[{qty:1, desc:'Wheel alignment', price:15000}], grand:15000})
    ]);
    const S = RF.Store; S.put('joblink', {id:'l1', from:'jc1', to:'inv1'}); S.put('joblink', {id:'l2', from:'jc2', to:'inv2'}); S.put('joblink', {id:'l3', from:'jc3', to:'inv3'});
    S.put('corp', {id:'co1', name:'Dangote Fleet', termsDays:30, creditLimit:0});
    S.put('jobtrack', {id:'jt_jc2', rootId:'jc2', stage:'Delivered', history:[{at:iso(30), what:'Stage → Received'}, {at:iso(6), what:'Stage → Ready for pickup'}]});
    S.put('jobtrack', {id:'jt_jc3', rootId:'jc3', stage:'Delivered', history:[{at:iso(80), what:'Stage → Received'}, {at:iso(2), what:'Stage → Ready for pickup'}]});
  });
  await page.reload(); await page.waitForTimeout(900);
  const openJob = async id => { await page.evaluate(id => { loadDoc(id); showTab('doc'); }, id); await page.waitForTimeout(700); };

  await step('13. a claim from the job: approved ₦450,000, excess ₦50,000 → insurer pays ₦400,000, customer ₦100,000', async () => {
    await openJob('jc1'); await c('#cpNewC');
    await page.fill('#clIns', 'AIICO Insurance'); await page.fill('#clNo', 'CLM-7781'); await page.fill('#clAp', '450000'); await page.fill('#clEx', '50000'); await page.selectOption('#clSt', 'Approved'); await c('#clS');
    const sp = await page.evaluate(() => RF.claimSplit(RF.Store.list('claim')[0]));
    if(sp.total !== 500000 || sp.insurer !== 400000 || sp.customer !== 100000 || sp.insOwed !== 400000) throw new Error(JSON.stringify(sp));
    if(!/Insurer pays ₦400,000/.test(await page.textContent('#cpBox'))) throw new Error(await page.textContent('#cpBox'));
  });
  await step('13. an approved supplementary raises the insurer share', async () => {
    await page.click('#cpBox [data-cpc]'); await page.waitForTimeout(300); await page.fill('#clSw', 'Hidden radiator support damage'); await page.fill('#clSa', '40000'); await c('#clSadd');
    await page.check('[data-sok="0"]'); await c('#clS'); const sp = await page.evaluate(() => RF.claimSplit(RF.Store.list('claim')[0])); if(sp.insurer !== 440000 || sp.customer !== 60000) throw new Error(JSON.stringify(sp));
  });
  await step('13. "Record insurer payment" opens the invoice with the payment filled in; added and saved, it shows as paid by the insurer', async () => {
    await page.click('#cpBox [data-cpc]'); await page.waitForTimeout(300); await c('#clPay'); await page.waitForTimeout(900);
    const f = await page.evaluate(() => [document.getElementById('docNo').value, document.getElementById('payAmount').value, document.getElementById('payMethod').value, document.getElementById('payReference').value]);
    if(f[0] !== 'INV-111' || f[1] !== '440000' || f[2] !== 'Insurer: AIICO Insurance' || f[3] !== 'Claim CLM-7781') throw new Error(JSON.stringify(f));
    await page.evaluate(() => { addPaymentEntry(); }); await page.waitForTimeout(200); await page.click('.bottombar .btn-save'); await page.waitForTimeout(900);
    const sp = await page.evaluate(() => RF.claimSplit(RF.Store.list('claim')[0])); if(sp.insPaid !== 440000 || sp.insOwed !== 0 || sp.custOwed !== 60000) throw new Error(JSON.stringify(sp));
  });
  await step('13. Workshop → Insurance: open claims and the insurer statement', async () => {
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=claims]');
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/AIICO Insurance/.test(t) || !/CLM-7781/.test(t) || !/insurer owes ₦0/.test(t) || !/customer owes ₦60,000/.test(t)) throw new Error(t.slice(0, 500));
  });
  await step('14. a retainer on the corporate account: included services used and jobs inside the SLA', async () => {
    await c('[data-seg=workshop][data-k=retainers]'); await page.click('[data-rts="co1"]'); await page.waitForTimeout(300);
    await page.fill('#rfF_0', '250000'); await page.fill('#rfF_2', '48'); await page.fill('#rfF_4', 'Wheel alignment = 2\nBrake inspection = 5'); await page.fill('#rfF_5', 'DGT 1 AB, DGT 2 AB'); await c('#rfMs'); await page.waitForTimeout(300);
    const r = await page.evaluate(m => { const x = RF.retainerReport(RF.Store.get('corp', 'co1'), m); return {jobs:x.jobs.length, value:x.value, used:x.used, met:x.met.length, missed:x.missed.length}; }, month);
    if(r.jobs !== 2 || r.value !== 50000 || r.used[0].used !== 3 || r.used[1].used !== 1 || r.met !== 1 || r.missed !== 1) throw new Error(JSON.stringify(r));
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/50% within SLA/.test(t) || !/Wheel alignment: 3 of 2 over/.test(t)) throw new Error(t.slice(0, 400));
  });
  await step('14. the monthly retainer report prints', async () => {
    await page.evaluate(() => { window.__p = ''; window.open = () => ({document:{write(h){ window.__p += h; }, close(){}}, print(){}, focus(){}}); }); await c('[data-rtp="co1"]');
    const p = await page.evaluate(() => window.__p); if(!/Retainer report — Dangote Fleet/.test(p) || !/DGT 2 AB/.test(p) || !/✗/.test(p)) throw new Error(p.slice(0, 300));
  });
  await step('12. outsource painting to a partner: on the job, in the directory, and the agreed price is a job cost', async () => {
    const before = await page.evaluate(() => RF.jobCosts(RF.Store.get('doc', 'inv1')).cost);
    await openJob('jc1'); await c('#cpNewO'); await page.fill('#rfF_0', 'Ade Spray Painting'); await page.fill('#rfF_1', 'Spray painting — bonnet and wing'); await page.fill('#rfF_2', '120000'); await c('#rfMs'); await page.waitForTimeout(400);
    const after = await page.evaluate(() => RF.jobCosts(RF.Store.get('doc', 'inv1'))); if(after.cost - before !== 120000 || after.outsourced !== 120000) throw new Error(before + ' ' + JSON.stringify(after));
    if(!/Spray painting — bonnet and wing → Ade Spray Painting/.test(await page.textContent('#cpBox'))) throw new Error('not on job');
  });
  await step('12. returned with a rating: the directory shows the partner\'s rating', async () => {
    await page.click('#cpBox [data-cpo]'); await page.waitForTimeout(300); await page.selectOption('#rfF_4', 'Returned'); await page.selectOption('#rfF_5', '4'); await c('#rfMs'); await page.waitForTimeout(300);
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=outs]');
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/Ade Spray Painting/.test(t) || !/★ 4 \(1\)/.test(t) || !/Nothing out at partners/.test(t)) throw new Error(t.slice(0, 400));
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
