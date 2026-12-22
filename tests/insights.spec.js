// v11.1 WORKSHOP INSIGHTS: profit by department / customer type / technician, WIP and debt ageing; reorder from usage and
// supplier prices; equipment calibration with "do not use"; fix library from past jobs.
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
  await page.evaluate(() => {
    const t = new Date().toLocaleDateString('en-CA'), ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
    const D = o => Object.assign({status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString(), date:t}, o);
    setDocsLocal([
      D({id:'jcA', type:'JOB CARD', docNo:'JC-A', custName:'Mr Bayo', vehReg:'A 1', vehMakeModel:'Toyota Camry 2012', jcTech:'Tunde', jcComplaint:'Rough idle, check engine light', jcDiagnosis:'P0171 lean — cracked intake hose'}),
      D({id:'invA', type:'INVOICE', docNo:'INV-A', custName:'Mr Bayo', vehReg:'A 1', vehMakeModel:'Toyota Camry 2012', division:'autocare', labour:[{qty:1, desc:'Replace intake hose', price:20000}], parts:[{qty:1, desc:'Intake hose Camry', price:15000}], grand:35000, paymentEntries:[{amount:35000}]}),
      D({id:'invB', type:'INVOICE', docNo:'INV-B', custName:'Dangote Fleet', vehReg:'B 1', division:'wheelcraft', labour:[{qty:4, desc:'Wheel alignment', price:15000}], grand:60000, date:ago(75)}),
      D({id:'jcC', type:'JOB CARD', docNo:'JC-C', custName:'Mrs Ada', vehReg:'C 1', vehMakeModel:'Honda CR-V', jcTech:'Sola'}),
      D({id:'qC', type:'QUOTATION', docNo:'QT-C', custName:'Mrs Ada', vehReg:'C 1', grand:120000})
    ]);
    const S = RF.Store; S.put('joblink', {id:'l1', from:'jcA', to:'invA'}); S.put('joblink', {id:'l3', from:'jcC', to:'qC'}); S.put('corp', {id:'co1', name:'Dangote Fleet', termsDays:30});
    S.put('jobtrack', {id:'jt_jcC', rootId:'jcC', stage:'Approved', tech:'Sola', history:[]});
    S.put('item', {id:'it1', name:'Brake pads (front) Corolla', reorderLevel:2, reorderQty:4, costPrice:9000, leadDays:7});
    S.put('item', {id:'it2', name:'Engine oil 5W-30 4L', reorderLevel:0, costPrice:18000, leadDays:3});
    S.put('stockmove', {id:'m1', itemId:'it1', qty:10, type:'receive', date:ago(80)}); S.put('stockmove', {id:'m2', itemId:'it1', qty:-9, type:'sale', date:ago(10)});
    S.put('stockmove', {id:'m3', itemId:'it2', qty:20, type:'receive', date:ago(85)}); S.put('stockmove', {id:'m4', itemId:'it2', qty:-18, type:'sale', date:ago(5)});
    S.put('po', {id:'po1', poNo:'PO-1', date:ago(80), supplier:'Ladipo Parts', status:'Received', lines:[{itemId:'it1', name:'Brake pads', qty:10, cost:8000}]});
    S.put('po', {id:'po2', poNo:'PO-2', date:ago(5), supplier:'Ladipo Parts', status:'Received', lines:[{itemId:'it1', name:'Brake pads', qty:4, cost:9200}]});
    S.put('tool', {id:'tA', name:'3D wheel aligner', serial:'AL-77', condition:'Good', calDays:180, calLast:ago(200), calBy:'Vendor'});
    S.put('tool', {id:'tB', name:'Wheel balancer', condition:'Good'});
  });
  await page.reload(); await page.waitForTimeout(900);
  const ins = async v => { await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=insights]'); if(v) await c(`[data-inv=${v}]`); };

  await step('16. profit by department and customer type, WIP from the approved quotation, debt aged 61–90 days', async () => {
    await ins(); await page.selectOption('#inPer', 'quarter'); await page.waitForTimeout(300);
    const p = await page.evaluate(() => { const [f, t] = [new Date(Date.now() - 90 * 864e5).toLocaleDateString('en-CA'), new Date().toLocaleDateString('en-CA')]; const x = RF.profitData(f, t);
      return {div:[...x.byDiv.keys()].sort(), type:[...x.byType.keys()].sort(), tech:[...x.byTech.keys()].sort(), wip:x.wip.map(w => w.value), age:[...x.age.entries()]}; });
    if(p.type.join('|') !== 'Corporate account|Walk-in / private' || !p.tech.includes('Tunde') || p.wip.join() !== '120000' || JSON.stringify(p.age) !== JSON.stringify([['Corporate account', [0, 0, 60000, 0]]])) throw new Error(JSON.stringify(p));
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/By department/.test(t) || !/Work in progress/.test(t) || !/C 1 · Mrs Ada/.test(t)) throw new Error(t.slice(0, 400));
  });
  await step('15. reorder from real usage: oil runs out before its lead time; pads below level; price rise shown', async () => {
    await ins('parts'); const s = await page.evaluate(() => RF.partsData().sug.map(x => [x.i.id, x.qty, x.daysLeft]));
    const oil = s.find(x => x[0] === 'it2'), pads = s.find(x => x[0] === 'it1');
    if(!oil || oil[1] !== Math.ceil(18 / 90 * 17 - 2) || !pads || pads[1] < 4) throw new Error(JSON.stringify(s));
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/\+15%/.test(t) || !/Ladipo Parts/.test(t)) throw new Error(t.slice(0, 400));
    await c('#inPreq'); const r = await page.evaluate(() => RF.Store.list('preq')[0]); if(r.status !== 'submitted' || r.lines.length !== s.length || !/^REQ/.test(r.no)) throw new Error(JSON.stringify(r));
  });
  await step('17. calibration: the aligner is overdue — "do not use" in Insights and on the Floor; recording it clears', async () => {
    await ins('equip'); let t = await page.textContent('#wsBody'); if(!/DO NOT USE — overdue/.test(t) || !/Do not use until calibrated: 3D wheel aligner/.test(t) || !/not set/.test(t)) throw new Error(t.slice(0, 300));
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(200); await c('[data-seg=workshop][data-k=floor]'); if(!/Calibration overdue — do not use: 3D wheel aligner/.test(await page.textContent('#wsBody'))) throw new Error('no floor warning');
    await ins('equip'); await page.click('[data-cal="tA"]'); await page.waitForTimeout(300); await page.fill('#rfF_1', new Date().toLocaleDateString('en-CA')); await page.fill('#rfF_3', 'CAL-2026-114'); await c('#rfMs'); await page.waitForTimeout(300);
    t = await page.textContent('#wsBody'); if(/DO NOT USE/.test(t) || !/CAL-2026-114/.test(t)) throw new Error(t.slice(0, 300));
    const log = await page.evaluate(() => RF.Store.get('tool', 'tA').calLog); if(log.length !== 1) throw new Error(JSON.stringify(log));
  });
  await step('19. fix library: "Camry P0171" finds the past job with what was found, the work and the parts', async () => {
    await ins('fix'); await page.fill('#fxQ', 'Camry P0171'); await c('#fxGo');
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' '); if(!/cracked intake hose/.test(t) || !/Replace intake hose/.test(t) || !/Intake hose Camry/.test(t)) throw new Error(t.slice(0, 500));
    await c('#fxSet'); await page.fill('#rfF_0', 'http://not-secure.example'); await c('#rfMs'); await page.waitForTimeout(200);
    if(!(await page.isVisible('#rfModal.on'))) throw new Error('http accepted'); await page.fill('#rfF_0', 'https://techdata.example.com'); await c('#rfMs'); await page.waitForTimeout(300);
    if(!(await page.$('a[href="https://techdata.example.com"]'))) throw new Error('no provider link');
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
