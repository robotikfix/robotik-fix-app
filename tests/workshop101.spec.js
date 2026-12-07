// v10.1 In-house Workshop work orders — both Fleet Manager editions (Nigeria /fleet/ and Global /fleet-global/).
// Module off: nothing new appears. Module on: job card from a failed daily check, waiting parts, part issued from the store,
// outside work, approval + sign-off with re-inspection clears the grounding, costs reach cost entries and the report.
const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = []; let fails = 0;
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ fails++; errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };

  for(const ed of [{path:'/fleet/', name:'Nigeria', ng:true}, {path:'/fleet-global/', name:'Global', ng:false}]){
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); localStorage.setItem('fleetg:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
    const F = await ctx.newPage(); F.on('pageerror', e => errors.push(ed.name + ' pageerror: ' + e.message)); F.on('dialog', d => d.accept());
    await F.goto(BASE + ed.path, {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
    await F.evaluate(ng => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); window.askConfirm = () => Promise.resolve(true);
      RF.Store.saveSetting({brand:{short:'Demo Fleet', companies:[ng ? {name:'Demo Fleet', address:'Lagos'} : {name:'Demo Fleet', address:'Accra', currency:'EUR'}]}}); }, ed.ng);
    const ids = await F.evaluate(() => { const S = RF.Store;
      const v = S.put('truck', {plate:'KJA 777 WS', fleetNo:'T-7', model:'Toyota Hilux', year:2020, type:'Pickup', status:'active', addedKm:40000, addedDate:'2026-01-01', km:41000});
      const p = S.put('fpart', {name:'Brake pads Hilux', qty:3, min:2, unitCost:5000});
      const m = S.put('fmech', {name:'Ade Mechanic', rate:3000, active:true});
      const inc = S.put('fincident', {no:'INC-T-001', vehicleId:v.id, when:new Date().toISOString(), type:'Accident / collision', desc:'Rear bumper damaged', status:'open'});
      return {v:v.id, p:p.id, m:m.id, inc:inc.id}; });
    const closeM = () => F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });
    const T = ed.name + ': ';

    // a failed safety check grounds the vehicle (the existing daily check)
    await F.evaluate(() => RF.Store.put('fdriver', {name:'Ada Driver', status:'active'}));
    await F.evaluate(id => RF.dailyCheck(id), ids.v); await F.waitForTimeout(250);
    await F.selectOption('#dcD', {label:'Ada Driver'}); await F.fill('#dcK', '41100');
    for(const r of await F.$$eval('[data-dci]', r => r.map(x => x.dataset.dci))){ if(r === 'Brakes'){ await F.click(`[data-dci="${r}"] [data-dcv="Fail"]`); await F.fill(`[data-dcn="${r}"]`, 'Pedal goes to the floor'); } else await F.click(`[data-dci="${r}"] [data-dcv="Pass"]`); }
    await F.click('#dcSave'); await F.waitForTimeout(400);

    await step(T + 'module off: no Workshop tab, no in-house buttons on checks, service or incidents, no workshop alerts', async () => {
      await F.evaluate(() => showTab('fchecks')); await F.waitForTimeout(300);
      const chk = await F.evaluate(() => [RF.ihOn(), RF.tabOk('fworkshop'), RF.isGrounded(Object.values(RF.Store.list('truck'))[0].id), !!document.querySelector('#view-fchecks [data-fcfix]'), !!document.querySelector('[data-fcij],[data-ijopen]')]);
      await F.evaluate(() => showTab('fservice')); await F.waitForTimeout(300);
      const svc = await F.evaluate(() => !!document.querySelector('[data-fsij]'));
      await F.evaluate(() => showTab('fincidents')); await F.waitForTimeout(300); await F.click('[data-fio]'); await F.waitForTimeout(300);
      const inc = await F.evaluate(() => [!!document.getElementById('inSave'), !!document.getElementById('inIJ')]);
      const al = await F.evaluate(() => RF.fleetAlerts().some(a => /in-house|workshop tool/.test(a.text)));
      if(chk[0] || chk[1] || !chk[2] || !chk[3] || chk[4] || svc || !inc[0] || inc[1] || al) throw new Error(JSON.stringify({chk, svc, inc, al}));
    });
    await step(T + 'module on: failed check → In-house job button → job card with downtime started and the defect linked', async () => {
      await F.evaluate(() => RF.Store.saveSetting({inhouse:{on:true, rate:2000, overhead:10, bays:['Bay 1'], std:{}}})); await F.waitForTimeout(200);
      await F.evaluate(() => showTab('fchecks')); await F.waitForTimeout(300);
      await F.click('[data-fcij]'); await F.waitForTimeout(500);
      const pre = await F.evaluate(() => [document.getElementById('rfF_0').value, document.getElementById('rfF_5').value, document.getElementById('rfF_10').checked]);
      if(pre[0] !== ids.v || !/Pedal goes to the floor/.test(pre[1]) || !pre[2]) throw new Error('form ' + JSON.stringify(pre));
      await F.fill('#rfF_8', 'Master cylinder seals worn'); await F.fill('#rfF_9', 'Replace master cylinder\nBleed brakes\nRoad test');
      await F.check(`#ijMx input[value="${ids.m}"]`); await F.click('#rfMs'); await F.waitForTimeout(500); await closeM();
      const r = await F.evaluate(() => { const j = RF.Store.list('fijob')[0], t = RF.Store.list('truck')[0]; return [j.status, j.source && j.source.kind, !!j.defectId, !!j.downFrom, (j.downIds || []).length, j.tasks.length, j.diagnosis, t.status, RF.isGrounded(t.id)]; });
      if(r[0] !== 'open' || r[1] !== 'check' || !r[2] || !r[3] || !r[4] || r[5] !== 3 || !/Master/.test(r[6]) || r[7] !== 'offroad' || !r[8]) throw new Error(JSON.stringify(r));
      await F.evaluate(() => showTab('fchecks')); await F.waitForTimeout(300);
      const b = await F.evaluate(() => [!!document.querySelector('[data-fcij]'), (document.querySelector('[data-ijopen]') || {}).textContent || '']);
      if(b[0] || !/IJ-/.test(b[1])) throw new Error('second job offered ' + JSON.stringify(b));
    });
    const jid = await F.evaluate(() => RF.Store.list('fijob')[0].id);
    await step(T + 'waiting parts, resume, issue a part (stock out, re-order alert), labour, task ticked', async () => {
      await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200);
      await F.click('#ijWait'); await F.waitForTimeout(150); await F.fill('#ptIn', 'Master cylinder'); await F.click('#ptOk'); await F.waitForTimeout(300);
      const st1 = await F.evaluate(id => RF.Store.get('fijob', id).status, jid); if(st1 !== 'parts') throw new Error('status ' + st1);
      await F.click('#ijGo'); await F.waitForTimeout(300);
      await F.click('#ijPart'); await F.waitForTimeout(200); await F.selectOption('#rfF_0', ids.p); await F.fill('#rfF_1', '2'); await F.click('#rfMs'); await F.waitForTimeout(400);
      await F.click('#ijHrs'); await F.waitForTimeout(200); await F.selectOption('#rfF_0', ids.m); await F.fill('#rfF_1', '2'); await F.fill('#rfF_3', 'cylinder + bleed'); await F.click('#rfMs'); await F.waitForTimeout(400);
      await F.check('[data-ijtask="0"]'); await F.waitForTimeout(200);
      const r = await F.evaluate(([id, p]) => [RF.Store.get('fijob', id).status, RF.Store.get('fpart', p).qty, RF.Store.get('fijob', id).parts.length, RF.Store.get('fijob', id).tasks[0].done, RF.fleetAlerts().some(a => /re-order|reorder|stock/i.test(a.text))], [jid, ids.p]);
      if(r[0] !== 'progress' || r[1] !== 1 || r[2] !== 1 || !r[3] || !r[4]) throw new Error(JSON.stringify(r));
    });
    await step(T + (ed.ng ? 'outside work and Send to Robotik Fix offered' : 'outside work; no Robotik Fix button or vendor'), async () => {
      const rob = await F.evaluate(() => !!document.getElementById('ijRob'));
      if(rob !== ed.ng) throw new Error('Robotik Fix button ' + rob);
      await F.click('#ijOut'); await F.waitForTimeout(200);
      const vend = await F.$$eval('#rfF_0 option', o => o.map(x => x.value));
      if(ed.ng ? !vend.includes('Robotik Fix') : vend.includes('Robotik Fix')) throw new Error('vendors ' + vend.join(','));
      await F.selectOption('#rfF_0', 'Other garage'); await F.fill('#rfF_2', 'Machined brake drums'); await F.fill('#rfF_3', '3000'); await F.click('#rfMs'); await F.waitForTimeout(400);
      const c = await F.evaluate(id => RF.ihCost(RF.Store.get('fijob', id)), jid);
      // parts 2×5000 + labour 2 h × 3000 + 10 % overhead + outside 3000
      if(c.parts !== 10000 || c.labour !== 6000 || Math.round(c.overhead) !== 600 || c.outside !== 3000 || c.total !== 19600) throw new Error(JSON.stringify(c));
      await closeM();
    });
    await step(T + 'failed re-inspection at sign-off sends the job back and keeps the vehicle grounded', async () => {
      await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijDone'); await F.waitForTimeout(200); await F.fill('#rfF_0', 'Replaced master cylinder'); await F.click('#rfMs'); await F.waitForTimeout(300);
      await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijClose'); await F.waitForTimeout(300);
      await F.fill('#apN', 'Fleet Manager'); await F.check('#apOk'); await F.click('#apGo'); await F.waitForTimeout(300);
      await F.fill('#rfF_0', 'Fleet Manager'); await F.selectOption('#rfF_3', 'fail'); await F.fill('#rfF_4', 'Pedal still soft'); await F.click('#rfMs'); await F.waitForTimeout(400);
      const r = await F.evaluate(id => [RF.Store.get('fijob', id).status, RF.isGrounded(RF.Store.get('fijob', id).vehicleId), RF.Store.list('fservice').length], jid);
      if(r[0] !== 'progress' || !r[1] || r[2] !== 0) throw new Error(JSON.stringify(r));
    });
    await step(T + 'sign-off with approval and a passed re-inspection clears the grounding and ends the downtime', async () => {
      await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijDone'); await F.waitForTimeout(200); await F.fill('#rfF_0', 'Bled again, pedal firm'); await F.click('#rfMs'); await F.waitForTimeout(300);
      await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijClose'); await F.waitForTimeout(300);
      await F.fill('#apN', 'Fleet Manager'); await F.check('#apOk'); await F.click('#apGo'); await F.waitForTimeout(300);
      await F.fill('#rfF_0', 'Fleet Manager'); await F.fill('#rfF_1', 'Fleet manager'); await F.selectOption('#rfF_3', 'pass'); await F.fill('#rfF_4', 'Road test OK');
      await F.click('#rfMs'); await F.waitForTimeout(300);
      const refused = await F.evaluate(id => RF.Store.get('fijob', id).status, jid); if(refused !== 'done') throw new Error('signed off without the safety confirmation: ' + refused);
      await F.check('#rfF_5'); await F.click('#rfMs'); await F.waitForTimeout(400);
      const r = await F.evaluate(id => { const S = RF.Store, j = S.get('fijob', id), c = S.get('fcheck', j.defectId), s = S.get('fservice', j.serviceId), t = S.get('truck', j.vehicleId);
        return [j.status, j.signedOffBy, !!j.downTo, c.fixed, c.repairId === s.id, s.vendor, s.cost, s.outsideCost, t.status, RF.isGrounded(t.id), S.list('fdown').filter(d => d.vehicleId === t.id && !d.to).length, !!(j.approvalUsed && j.approvalUsed.name)]; }, jid);
      if(r[0] !== 'closed' || r[1] !== 'Fleet Manager' || !r[2] || !r[3] || !r[4] || r[5] !== 'In-house' || r[6] !== 19600 || r[7] !== 3000 || r[8] !== 'active' || r[9] || r[10] || !r[11]) throw new Error(JSON.stringify(r));
    });
    await step(T + 'costs show in cost entries (cost per vehicle / budgets) and in the workshop report', async () => {
      const ce = await F.evaluate(v => { const p = RF.periodOf('month'); return RF.costEntries(p.f, p.t).filter(c => c.vehicleId === v && c.cat === 'Maintenance').reduce((a, c) => a + c.amount, 0); }, ids.v);
      if(ce !== 19600) throw new Error('cost entries ' + ce);
      const R = await F.evaluate(() => RF.ihReport(365)); const bv = R.byVeh.find(x => x.vehicleId === ids.v);
      if(!bv || bv.total !== 19600 || bv.outside !== 3000 || !(bv.downH >= 0) || !R.partsUsed.some(p => p.name === 'Brake pads Hilux' && p.qty === 2 && p.cost === 10000) || R.split.outsideOnJobs !== 3000 || Math.round(R.split.inhouse) !== 16600) throw new Error(JSON.stringify(R).slice(0, 400));
      await F.evaluate(() => { RF.setSeg('fworkshop', 'report'); showTab('fworkshop'); }); await F.waitForTimeout(300);
      const t = await F.textContent('#view-fworkshop'); if(!/KJA 777 WS|T-7/.test(t) || !/Brake pads Hilux/.test(t) || !/Downtime/.test(t) || !/In-house vs outside/.test(t)) throw new Error(t.slice(0, 300));
      if(!ed.ng && !/€/.test(t)) throw new Error('global report not in the organisation currency');
      await F.screenshot({path:__dirname + '/shots/workshop101-report-' + ed.name + '.png', fullPage:true});
    });
    await step(T + 'parts store: stock in raises the quantity at a weighted cost', async () => {
      await F.evaluate(() => { RF.setSeg('fworkshop', 'parts'); RF.renderInhouse(); }); await F.waitForTimeout(200);
      await F.click(`[data-ijpin="${ids.p}"]`); await F.waitForTimeout(200); await F.fill('#rfF_0', '3'); await F.fill('#rfF_1', '7000'); await F.click('#rfMs'); await F.waitForTimeout(300);
      const p = await F.evaluate(id => RF.Store.get('fpart', id), ids.p); if(p.qty !== 4 || p.unitCost !== 6500 || (p.ins || []).length !== 1) throw new Error(JSON.stringify(p));
    });
    await step(T + 'maintenance reminder and incident open job cards too', async () => {
      const r = await F.evaluate(v => { RF.ihJobFrom('reminder', v, {keys:'oil,airf', labels:'Engine oil, Air filter'}); return 1; }, ids.v); await F.waitForTimeout(400);
      const a = await F.evaluate(() => [document.getElementById('rfF_1').value, document.getElementById('rfF_5').value]); if(a[0] !== 'Routine service' || !/Engine oil/.test(a[1])) throw new Error('reminder ' + JSON.stringify(a));
      await F.click('#rfMc'); await F.waitForTimeout(100);
      await F.evaluate(id => RF.ihJobFrom('incident', id), ids.inc); await F.waitForTimeout(400);
      const b = await F.evaluate(() => [document.getElementById('rfF_1').value, document.getElementById('rfF_5').value]); if(b[0] !== 'Body / paint' || !/INC-T-001/.test(b[1])) throw new Error('incident ' + JSON.stringify(b));
      await F.click('#rfMc');
    });
    await step(T + 'a reminder job marks its maintenance items done when signed off', async () => {
      const r = await F.evaluate(v => { const S = RF.Store, j = S.put('fijob', {no:'IJ-T9', vehicleId:v, type:'Routine service', complaint:'Maintenance due', items:['oil'], status:'done', opened:new Date().toISOString(), doneAt:new Date().toISOString(), mechIds:[], parts:[], outside:[{vendor:'Other garage', desc:'oil change', cost:1000}], approval:{name:'FM', level:'Fleet manager', amount:1000}, source:{kind:'reminder', id:v + ':oil'}});
        const s = RF.closeIJob(j.id, {signedBy:'Fleet Manager'}); return [s.items.join(','), S.get('fijob', j.id).status]; }, ids.v);
      if(r[0] !== 'oil' || r[1] !== 'closed') throw new Error(JSON.stringify(r));
    });
    await step(T + 'switched off again: the tab and the check buttons go, records stay', async () => {
      await F.evaluate(() => RF.Store.saveSetting({inhouse:Object.assign({}, RF.ihCfg(), {on:false})})); await F.waitForTimeout(300);
      await F.evaluate(() => showTab('fchecks')); await F.waitForTimeout(300);
      const r = await F.evaluate(() => [RF.tabOk('fworkshop'), !!document.querySelector('[data-fcij],[data-ijopen]'), RF.Store.list('fijob').length]);
      if(r[0] || r[1] || r[2] !== 2) throw new Error(JSON.stringify(r));
    });
    await ctx.close();
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(fails ? 1 : 0);
})();
