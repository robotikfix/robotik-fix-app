// v10.8 WORKSHOP FLOOR: production board by bay, waiting reasons, TV mode, productivity, apprentices, inspection → quotation,
// QC by a second person, release rules and gate pass, bookings week with technicians.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:1280, height:900}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|version\.json/i.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8080/index.html'); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  const ws = async k => { await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await page.click('[data-seg=workshop][data-k=' + k + ']'); await page.waitForTimeout(400); };
  await page.evaluate(() => {
    const Store = RF.Store, today = () => new Date().toLocaleDateString('en-CA'), t = today(), D = o => Object.assign({status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString(), date:t}, o);
    setDocsLocal([
      D({id:'jc1', type:'JOB CARD', docNo:'JC-701', custName:'Mrs Bisi', custPhone:'0802', vehReg:'LSD 701 AB', vehMakeModel:'Toyota Camry', jcTech:'Tunde'}),
      D({id:'inv1', type:'INVOICE', docNo:'INV-701', custName:'Mrs Bisi', vehReg:'LSD 701 AB', jcTech:'Tunde', labour:[{qty:1, desc:'Brake service', price:20000}], grand:20000}),
      D({id:'jc2', type:'JOB CARD', docNo:'JC-702', custName:'Mr Ojo', vehReg:'KJA 702 CD', vehMakeModel:'Honda Accord', jcTech:'Sola'})
    ]);
    Store.saveSetting({bays:'Lift 1, Lift 2, Alignment bay', hourlyRate:10000, shiftHours:8});
    Store.put('joblink', {id:'jl1', from:'jc1', to:'inv1'});
    Store.put('worker', {id:'w1', name:'Tunde', role:'Mechanic', active:true}); Store.put('worker', {id:'w2', name:'Sola', role:'Apprentice', active:true});
    Store.put('timelog', {id:'tl1', userId:'u_tunde', userName:'Tunde', docId:'inv1', start:new Date(Date.now() - 3 * 3600e3).toISOString(), end:new Date(Date.now() - 3600e3).toISOString(), minutes:120});
    Store.put('jobtrack', {id:'jt_jc1', rootId:'jc1', stage:'In progress', tech:'Tunde', bay:'Lift 1', promised:today(), history:[{at:new Date(Date.now() - 5 * 3600e3).toISOString(), by:'x', what:'Stage → In progress'}]});
    Store.put('jobtrack', {id:'jt_jc2', rootId:'jc2', stage:'Received', tech:'Sola', history:[]});
    Store.put('appt', {id:'ap1', date:today(), time:'10:00', duration:120, bay:'Alignment bay', custName:'Mr Ade', vehReg:'ABC 1', status:'Booked', tech:'Tunde'});
  });
  await page.reload(); await page.waitForTimeout(900);

  await step('1. floor: jobs in bay columns with technician, time in stage, promised date and today\'s bookings', async () => {
    await ws('floor'); const t = await page.textContent('#wsBody');
    if(!/Lift 1/.test(t) || !/LSD 701 AB/.test(t) || !/Tunde/.test(t) || !/in this stage/.test(t) || !/No bay yet/.test(t) || !/KJA 702 CD/.test(t) || !/10:00 ABC 1/.test(t)) throw new Error(t.slice(0, 500));
    const col = await page.evaluate(() => [...document.querySelectorAll('.fl-col')].find(x => /Lift 1/.test(x.querySelector('h3').textContent)).textContent); if(!/LSD 701 AB/.test(col)) throw new Error('not in Lift 1');
  });
  await step('1. assign a bay and set a waiting reason; it shows on the card and in the job history', async () => {
    await page.selectOption('[data-flbay="jc2"]', 'Lift 2'); await page.waitForTimeout(400);
    if((await page.evaluate(() => RF.trackOf('jc2').bay)) !== 'Lift 2') throw new Error('bay');
    await c('[data-flhold="jc2"]'); await page.selectOption('#rfF_0', 'parts'); await page.fill('#rfF_1', 'Front pads from Ladipo, Thursday'); await c('#rfMs'); await page.waitForTimeout(300);
    const t = await page.textContent('#wsBody'); if(!/Waiting for parts: Front pads from Ladipo/.test(t)) throw new Error(t.slice(0, 400));
    const h = await page.evaluate(() => RF.trackOf('jc2').history.map(x => x.what).join('|')); if(!/Bay → Lift 2/.test(h) || !/Waiting: Waiting for parts/.test(h)) throw new Error(h);
  });
  await step('1. TV mode hides the controls and leaves with Escape', async () => {
    await c('#flTv'); const on = await page.evaluate(() => document.body.classList.contains('fl-tv-on') && !document.querySelector('[data-flnx]'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300); const off = await page.evaluate(() => !document.body.classList.contains('fl-tv-on') && !!document.querySelector('[data-flnx]'));
    if(!on || !off) throw new Error(on + ' ' + off);
  });
  await step('2. productivity: 2 h clocked, 2 h sold (₦20,000 labour ÷ ₦10,000/h), efficiency 100 %', async () => {
    await ws('prod'); const row = await page.evaluate(() => [...document.querySelectorAll('#wsBody tr')].map(r => r.textContent.replace(/\s+/g, ' ')).find(x => /Tunde/.test(x)) || '');
    if(!/2\.0 h.*2\.0 h.*100%/.test(row)) throw new Error(row);
  });
  await step('2. apprentice: grade, mentor and two skills signed off (who and when kept)', async () => {
    await page.click('#wsBody [data-apw="w2"]'); await page.waitForTimeout(300);
    await page.selectOption('#apG', 'Apprentice — year 2'); await page.fill('#apM', 'Tunde'); await page.check('.aps[data-i="0"]'); await page.check('.aps[data-i="2"]'); await c('#apS');
    const w = await page.evaluate(() => RF.Store.get('worker', 'w2')); if(w.grade !== 'Apprentice — year 2' || w.mentor !== 'Tunde' || Object.keys(w.skills).length !== 2 || !w.skills['Oil and filter service'].at) throw new Error(JSON.stringify(w));
    if(!/2 of 12/.test(await page.textContent('#wsBody'))) throw new Error('progress');
  });
  await step('3. inspection report: Attention/Urgent items and a low tyre become quotation lines', async () => {
    await page.evaluate(() => { newDocument(); showTab('doc'); }); await page.waitForTimeout(400);
    await page.selectOption('#docType', 'INSPECTION REPORT'); await page.dispatchEvent('#docType', 'change'); await page.waitForTimeout(400);
    await page.fill('#vehReg', 'DVI 1'); await page.fill('#custName', 'Mr Dvi');
    await page.evaluate(() => { const rows = [...document.querySelectorAll('#rpChecklistTable .chk-row')];
      const set = (txt, s, m) => { const r = rows.find(x => x.querySelector('.rp-item').textContent === txt); r.querySelector('.chk-status').value = s; r.querySelector('.chk-remark').value = m || ''; };
      set('Front pads / shoes', 'Urgent', '2 mm left'); set('Engine oil level & condition', 'Attention'); set('Wipers & washers', 'OK');
      const ty = [...document.querySelectorAll('#rpTyreTable tbody tr')].find(x => x.dataset.pos === 'Front Left'); ty.querySelector('.ty-tread').value = '1.5'; });
    await page.evaluate(() => { window.askConfirm = () => Promise.resolve(true); document.getElementById('convertBtn').click(); }); await page.waitForTimeout(1500);
    const lab = await page.evaluate(() => [document.getElementById('docType').value, [...document.querySelectorAll('#labourTable .desc-input')].map(i => i.value).filter(Boolean)]);
    if(lab[0] !== 'QUOTATION' || !lab[1].some(x => /Front pads \/ shoes — URGENT: 2 mm left/.test(x)) || !lab[1].some(x => /Engine oil.*needs attention/.test(x)) || !lab[1].some(x => /Tyre Front Left — tread 1\.5 mm/.test(x)) || lab[1].some(x => /Wiper/.test(x))) throw new Error(JSON.stringify(lab));
  });
  await step('4. QC: someone who clocked time on the job is refused (sign-off is by the signed-in person)', async () => {
    const r = await page.evaluate(() => { RF.Store.put('timelog', {id:'tl_me', userId:'local', userName:'Owner', docId:'jc2', minutes:5}); return RF.qcConflict('jc2') && !RF.qcConflict('jc1'); });
    if(!r) throw new Error('conflict check');
  });
  await step('4. release: unpaid invoice → only an admin with a reason; the release basis is recorded', async () => {
    await page.evaluate(() => RF.saveTrack('jc1', {stage:'Quality check'}, 'x')); await page.waitForTimeout(200);
    await page.evaluate(() => { const t = RF.trackOf('jc1'); RF.Store.put('jobtrack', Object.assign({}, t, {qc:{passed:true, by:'Kemi', byId:'u_kemi', at:new Date().toISOString()}})); });
    const rc = await page.evaluate(() => RF.releaseCheck('jc1')); if(rc.ok || !/not paid/.test(rc.why)) throw new Error(JSON.stringify(rc));
    await page.evaluate(() => { window.askConfirm = () => Promise.resolve(false); RF.saveTrack('jc1', {stage:'Delivered'}, 'Stage → Delivered'); }); await page.waitForTimeout(300);
    if(!(await page.isVisible('#rfModal.on'))) throw new Error('no admin release form');
    await page.fill('#rfF_1', 'Known customer — pays Friday'); await c('#rfMs'); await page.waitForTimeout(500);
    const t = await page.evaluate(() => RF.trackOf('jc1')); if(t.stage !== 'Delivered' || t.release.basis !== 'admin' || !/Friday/.test(t.release.reason)) throw new Error(JSON.stringify(t.release));
  });
  await step('4. release: a paid job is released straight away, basis "paid"; the gate pass prints', async () => {
    await page.evaluate(() => { const Store = RF.Store, trackOf = RF.trackOf, today = () => new Date().toLocaleDateString('en-CA'); setDocsLocal(getDocsLocal().concat([{id:'inv2', type:'INVOICE', docNo:'INV-702', date:today(), status:'Paid', custName:'Mr Ojo', vehReg:'KJA 702 CD', grand:5000, paymentEntries:[{amount:5000}], labour:[], parts:[], companyIdx:0}])); Store.put('joblink', {id:'jl2', from:'jc2', to:'inv2'});
      const t = trackOf('jc2'); Store.put('jobtrack', Object.assign({}, t, {stage:'Ready for pickup', qc:{passed:true, by:'Kemi', byId:'u_kemi', at:new Date().toISOString()}})); });
    await page.reload(); await page.waitForTimeout(800);
    const r = await page.evaluate(() => { window.__printed = ''; window.open = () => ({document:{write(h){ window.__printed += h; }, close(){}}, print(){}, focus(){}}); window.askConfirm = () => Promise.resolve(true); RF.saveTrack('jc2', {stage:'Delivered'}, 'Stage → Delivered'); return RF.releaseCheck('jc2'); });
    await page.waitForTimeout(700); const t = await page.evaluate(() => [RF.trackOf('jc2').release, window.__printed || '']);
    if(!r.ok || t[0].basis !== 'paid' || !/GATE PASS/.test(t[1]) || !/KJA 702 CD/.test(t[1]) || !/Paid in full/.test(t[1])) throw new Error(JSON.stringify(t).slice(0, 300));
  });
  await step('5. bookings week: bays × days, booked hours against capacity, technicians', async () => {
    await page.evaluate(() => showTab('book')); await page.waitForTimeout(300); await page.click('[data-seg=book][data-k=week]'); await page.waitForTimeout(400);
    const t = await page.textContent('#view-book'); if(!/Alignment bay/.test(t) || !/2 \/ 8 h/.test(t) || !/10:00 ABC 1 · Tunde/.test(t) || !/Technicians \(booked hours\)/.test(t)) throw new Error(t.slice(0, 500));
    if(!(await page.isVisible('[data-seg=book][data-k=week].on'))) throw new Error('week tab not on');
  });
  await step('5. bookings week in a six-day workshop: Sunday shows when it has a live booking or is the chosen day (v11.9.2)', async () => {
    const r = await page.evaluate(async () => { const wait = () => new Promise(ok => setTimeout(ok, 150)), pick = async d => { const i = document.querySelector('#wkDay'); i.value = d; i.onchange({target:i}); await wait(); };
      const add = (iso, n) => { const x = new Date(iso + 'T12:00'); x.setDate(x.getDate() + n); return [x.getFullYear(), String(x.getMonth() + 1).padStart(2, '0'), String(x.getDate()).padStart(2, '0')].join('-'); };
      const seen = () => { const h = [...document.querySelectorAll('#view-book table.wk th')].map(x => x.textContent); return {sun:h.some(x => /Sun/.test(x)), booked:/SUN 1/.test(document.querySelector('#view-book').textContent)}; };
      const start = document.querySelector('#wkDay').value, mon = '2027-03-08', sun = add(mon, 6), put = s => RF.Store.put('appt', {id:'apSun', date:sun, time:'09:00', duration:60, bay:'Alignment bay', custName:'Mrs Sunday', vehReg:'SUN 1', status:s, tech:'Tunde'}), out = {};
      await pick(add(mon, 2)); out.none = seen(); await pick(sun); out.chosen = seen();
      put('Booked'); await pick(add(mon, 2)); out.booking = seen(); await pick(add(mon, 9)); out.nextWeek = seen(); await pick(add(mon, -5)); out.weekBefore = seen();
      put('Cancelled'); await pick(add(mon, 2)); out.cancelled = seen(); await pick(start); return out; });
    const want = {none:[false, false], chosen:[true, false], booking:[true, true], nextWeek:[false, false], weekBefore:[false, false], cancelled:[false, false]};
    for(const k in want) if(r[k].sun !== want[k][0] || r[k].booked !== want[k][1]) throw new Error(k + ' ' + JSON.stringify(r));
  });
  await step('5. a booking form has a technician, and a double-booked technician is flagged', async () => {
    await c('#rfAddAppt'); const labels = await page.$$eval('#rfModal label', l => l.map(x => x.textContent).join('|')); if(!/Technician/.test(labels)) throw new Error(labels);
    const ix = await page.$$eval('#rfModal .field', f => f.findIndex(x => /Technician/.test(x.textContent)));
    await page.fill('#rfF_0', 'Mrs Clash'); await page.fill('#rfF_6', '10:30'); await page.fill('#rfF_' + ix, 'Tunde'); await c('#rfMs'); await page.waitForTimeout(300);
    const toast = await page.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' ')); if(!/Tunde is already booked at 10:00/.test(toast)) throw new Error(toast);
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
