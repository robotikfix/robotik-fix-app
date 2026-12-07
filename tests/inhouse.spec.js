const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  const errors = []; let fails = 0;
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ fails++; errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); localStorage.setItem('fleetg:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message)); F.on('dialog', d => d.accept());
  await F.goto(BASE + '/fleet/', {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
  await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); window.askConfirm = () => Promise.resolve(true); RF.Store.saveSetting({brand:{short:'Demo Fleet', companies:[{name:'Demo Fleet', address:'Lagos'}]}}); });
  const ids = await F.evaluate(() => { const S = RF.Store; const v = S.put('truck', {plate:'KJA 501 AA', fleetNo:'T-5', model:'Toyota Hilux', year:2020, type:'Pickup', status:'active', addedKm:40000, addedDate:'2026-01-01'});
    const p = S.put('fpart', {name:'Brake pads Hilux', qty:10, min:2, unitCost:5000}); return {v:v.id, p:p.id}; });
  const closeM = () => F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });

  await step('off by default: no Workshop tab', async () => {
    const r = await F.evaluate(() => [RF.ihOn(), RF.tabOk('fworkshop'), document.getElementById('rfTab_fworkshop') && document.getElementById('rfTab_fworkshop').classList.contains('rf-prof-hide')]);
    if(r[0] || r[1] || !r[2]) throw new Error(JSON.stringify(r));
  });
  await step('admin switches it on in Setup: rate, overhead, bays, standard hours', async () => {
    await F.evaluate(() => showTab('sync')); await F.waitForTimeout(400);
    if(!(await F.$('#rfIhCard'))) throw new Error('no setup card');
    await F.check('#ihOn'); await F.fill('#ihRate', '2000'); await F.fill('#ihOh', '10'); await F.fill('#ihBays', 'Bay 1\nBay 2'); await F.click('#ihSave'); await F.waitForTimeout(300);
    const r = await F.evaluate(() => [RF.ihOn(), RF.ihCfg().rate, RF.ihCfg().overhead, RF.ihCfg().bays.join('|'), RF.ihCfg().std.Repair, RF.tabOk('fworkshop'), document.getElementById('rfTab_fworkshop').classList.contains('rf-prof-hide')]);
    if(!r[0] || r[1] !== 2000 || r[2] !== 10 || r[3] !== 'Bay 1|Bay 2' || r[4] !== 4 || !r[5] || r[6]) throw new Error(JSON.stringify(r));
  });
  const mk = await F.evaluate(() => { const S = RF.Store; return {a:S.put('fmech', {name:'Ade Mechanic', rate:3000, active:true}).id, b:S.put('fmech', {name:'Bola Electrician', active:true}).id}; });
  await step('new job card; a second job in the same bay on the same day is refused', async () => {
    await F.evaluate(() => showTab('fworkshop')); await F.waitForTimeout(300); await F.click('#ijNew'); await F.waitForTimeout(200);
    await F.selectOption('#rfF_0', ids.v); await F.selectOption('#rfF_1', 'Brakes'); await F.selectOption('#rfF_3', 'Bay 1'); await F.fill('#rfF_5', 'Brakes squeal, pads worn');
    await F.check(`#ijMx input[value="${mk.a}"]`); await F.check(`#ijMx input[value="${mk.b}"]`); await F.click('#rfMs'); await F.waitForTimeout(400); await closeM();
    await F.click('#ijNew'); await F.waitForTimeout(200); await F.selectOption('#rfF_0', ids.v); await F.selectOption('#rfF_3', 'Bay 1'); await F.fill('#rfF_5', 'Second job'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const r = await F.evaluate(() => [RF.Store.list('fijob').length, RF.Store.list('fijob')[0].no, RF.Store.list('fijob')[0].mechIds.length]);
    if(r[0] !== 1 || !/^IJ-/.test(r[1]) || r[2] !== 2) throw new Error(JSON.stringify(r)); await closeM();
  });
  const jid = await F.evaluate(() => RF.Store.list('fijob')[0].id);
  await step('clock on/off; typed hours; parts from the store reduce stock and post no cost yet', async () => {
    await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200);
    await F.click(`[data-ijon="${mk.a}"]`); await F.waitForTimeout(250);
    const st = await F.evaluate(id => RF.Store.get('fijob', id).status, jid); if(st !== 'progress') throw new Error('status ' + st);
    await F.click(`[data-ijoff="${mk.a}"]`); await F.waitForTimeout(250);
    await F.evaluate(([id, a, b]) => { const S = RF.Store; S.list('flabour').forEach(l => S.remove('flabour', l.id)); S.put('flabour', {jobId:id, mechId:a, hours:2, note:'pads'}); S.put('flabour', {jobId:id, mechId:b, hours:1, note:'sensor'}); }, [jid, mk.a, mk.b]);
    await closeM(); await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200);
    await F.click('#ijPart'); await F.waitForTimeout(200); await F.selectOption('#rfF_0', ids.p); await F.fill('#rfF_1', '2'); await F.click('#rfMs'); await F.waitForTimeout(400);
    const r = await F.evaluate(([id, p]) => [RF.Store.get('fpart', p).qty, RF.Store.get('fijob', id).parts.length, RF.Store.list('fpartuse').filter(u => u.jobId === id).length, RF.Store.list('fservice').length], [jid, ids.p]);
    if(r[0] !== 8 || r[1] !== 1 || r[2] !== 1 || r[3] !== 0) throw new Error(JSON.stringify(r)); await closeM();
  });
  await step('true cost: parts + labour at each mechanic\'s rate + overhead', async () => {
    const c = await F.evaluate(id => RF.ihCost(RF.Store.get('fijob', id)), jid);
    if(c.parts !== 10000 || c.labour !== 8000 || Math.round(c.overhead) !== 800 || c.total !== 18800 || c.hours !== 3) throw new Error(JSON.stringify(c));
  });
  await step('work done, then a fleet manager closes it: one service record with the full in-house cost', async () => {
    await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijDone'); await F.waitForTimeout(200); await F.fill('#rfF_0', 'Replaced front pads'); await F.click('#rfMs'); await F.waitForTimeout(300);
    await F.evaluate(id => RF.ijobModal(id), jid); await F.waitForTimeout(200); await F.click('#ijClose'); await F.waitForTimeout(300);
    // v10.1: no approval on the job yet → the approval policy asks for an approving officer, then the sign-off form
    await F.fill('#apN', 'Fleet Manager'); await F.check('#apOk'); await F.click('#apGo'); await F.waitForTimeout(300);
    await F.fill('#rfF_0', 'Fleet Manager'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const r = await F.evaluate(id => { const j = RF.Store.get('fijob', id), s = RF.Store.get('fservice', j.serviceId); return [j.status, s && s.vendor, s && s.cost, s && s.labourHours, s && s.type, s && (s.lines || []).length, RF.Store.list('fservice').length]; }, jid);
    if(r[0] !== 'closed' || r[1] !== 'In-house' || r[2] !== 18800 || r[3] !== 3 || r[4] !== 'Brakes' || r[5] !== 2 || r[6] !== 1) throw new Error(JSON.stringify(r)); await closeM();
  });
  await step('checks: repeat repair within 30 days and labour over the standard time are flagged', async () => {
    const r = await F.evaluate(([v, a]) => { const S = RF.Store; const j = S.put('fijob', {no:'IJ-T2', vehicleId:v, type:'Brakes', complaint:'squeal again', status:'done', opened:new Date().toISOString(), doneAt:new Date().toISOString(), mechIds:[a], parts:[]});
      S.put('flabour', {jobId:j.id, mechId:a, hours:5}); return RF.ihFlags(S.get('fijob', j.id)).map(f => f[1]); }, [ids.v, mk.a]);
    if(!r.some(x => /Repeat repair/.test(x)) || !r.some(x => /over the standard 2.0 h/.test(x))) throw new Error(JSON.stringify(r));
  });
  await step('approved in-house repair request → job card; closing moves the request on with no second cost', async () => {
    const rid = await F.evaluate(v => RF.Store.put('freq', {no:'MR-T1', vehicleId:v, fault:'Alternator not charging', diagnosis:'Worn brushes', workshop:'In-house', stage:'approved', estimate:20000, approved:20000, history:[]}).id, ids.v);
    await F.evaluate(id => RF.reqAction(RF.Store.get('freq', id)), rid); await F.waitForTimeout(300);
    const pre = await F.evaluate(() => [document.getElementById('rfF_6').value, document.getElementById('rfF_5').value]); if(!pre[0] || !/MR-T1/.test(pre[1])) throw new Error('form ' + JSON.stringify(pre));
    await F.selectOption('#rfF_3', 'Bay 2'); await F.check(`#ijMx input[value="${mk.b}"]`); await F.click('#rfMs'); await F.waitForTimeout(400); await closeM();
    const r = await F.evaluate(([id, b]) => { const S = RF.Store, j = S.list('fijob').find(x => x.reqId === id); S.put('flabour', {jobId:j.id, mechId:b, hours:2}); S.put('fijob', Object.assign({}, S.get('fijob', j.id), {status:'done', workDone:'Replaced brushes', doneAt:new Date().toISOString()})); const s = RF.closeIJob(j.id);
      const n0 = S.list('fservice').length, rq = S.get('freq', id);
      const again = S.put('fservice', {vehicleId:rq.vehicleId, date:'2026-12-05', type:'Repair', vendor:'In-house', desc:'release', cost:4400, reqId:id, items:[]});
      return [rq.stage, rq.ijobId === j.id, rq.ijobCost, again.id === s.id, S.list('fservice').length === n0]; }, [rid, mk.b]);
    if(r[0] !== 'repaired' || !r[1] || r[2] !== 4400 || !r[3] || !r[4]) throw new Error(JSON.stringify(r)); await closeM();
  });
  await step('report: in-house vs outside for the same kind of job, mechanics table', async () => {
    await F.evaluate(v => RF.Store.put('fservice', {vehicleId:v, date:new Date().toISOString().slice(0, 10), type:'Brakes', vendor:'Other garage', desc:'pads', cost:30000, items:[]}), ids.v);
    const R = await F.evaluate(() => RF.ihReport(365)); const b = R.cmp.find(x => x.type === 'Brakes');
    if(!b || b.inAvg !== 18800 || b.outAvg !== 30000 || Math.round(R.saving) !== 11200 || !R.byMech.length) throw new Error(JSON.stringify(R.cmp));
    await F.evaluate(() => { RF.setSeg('fworkshop', 'report'); showTab('fworkshop'); }); await F.waitForTimeout(300);
    const t = await F.textContent('#view-fworkshop'); if(!/saved about/.test(t) || !/Ade Mechanic/.test(t)) throw new Error(t.slice(0, 300));
    await F.screenshot({path:__dirname + '/shots/inhouse-report.png'});
  });
  await step('tools due show in alerts; bays grid renders', async () => {
    await F.evaluate(() => RF.Store.put('ftool', {name:'Torque wrench', calibDue:new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), status:'ok'}));
    const a = await F.evaluate(() => RF.fleetAlerts().map(x => x.text).join(' | ')); if(!/calibration or service/.test(a)) throw new Error(a.slice(0, 300));
    await F.evaluate(() => { RF.setSeg('fworkshop', 'bays'); RF.renderInhouse(); }); await F.waitForTimeout(200); const t = await F.textContent('#view-fworkshop'); if(!/Bay 1/.test(t)) throw new Error(t.slice(0, 200));
    await F.evaluate(() => { RF.setSeg('fworkshop', 'jobs'); RF.renderInhouse(); }); await F.waitForTimeout(200); await F.screenshot({path:__dirname + '/shots/inhouse-jobs.png', fullPage:true});
  });
  await step('AI assistant (fleet): workshop topic appears and answers from the job cards', async () => {
    const r = await F.evaluate(() => [RF.rfAiTopics().map(x => x[0]).join(','), RF.rfAiAnswer('in-house workshop jobs')]);
    if(!/workshop/.test(r[0]) || !/IJ-T2/.test(r[1])) throw new Error(JSON.stringify(r).slice(0, 300));
  });
  await step('switching it off hides the tab again (no hang); records stay', async () => {
    await F.evaluate(() => showTab('fworkshop'));
    const t0 = Date.now();
    await Promise.race([F.evaluate(() => RF.Store.saveSetting({inhouse:Object.assign({}, RF.ihCfg(), {on:false})})), new Promise((_, rej) => setTimeout(() => rej(new Error('hang')), 8000))]);
    await F.waitForTimeout(300);
    const r = await F.evaluate(() => [RF.tabOk('fworkshop'), RF.Store.list('fijob').length, RF.fleetAlerts().some(a => /in-house|calibration/.test(a.text)), (document.querySelector('#view-fworkshop.on, #view-fworkshop.active') ? 'fworkshop' : '')]);
    if(r[0] || r[1] < 2 || r[2] || r[3] === 'fworkshop') throw new Error(JSON.stringify(r));
  });
  const ctx2 = await browser.newContext({viewport:{width:390, height:844}}); const G = await ctx2.newPage(); G.on('pageerror', e => errors.push('global pageerror: ' + e.message));
  await G.goto(BASE + '/fleet-global/', {waitUntil:'domcontentloaded', timeout:20000}).catch(e => console.log('goto err', e.message.slice(0,100))); await G.waitForTimeout(1500);
  await step('global Fleet Manager: in-house module present (off) and the AI button is offered', async () => {
    const r = await G.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); return [typeof RF.ihOn, RF.ihOn(), RF.tabOk('fworkshop'), RF.rfAiAllowed()]; });
    if(r[0] !== 'function' || r[1] || r[2] || !r[3]) throw new Error(JSON.stringify(r));
  });
  const ctx3 = await browser.newContext({viewport:{width:390, height:844}}); const W = await ctx3.newPage(); W.on('pageerror', e => errors.push('workshop pageerror: ' + e.message));
  await W.goto(BASE + '/', {waitUntil:'domcontentloaded'}); await W.waitForTimeout(1500);
  await step('workshop app: no Workshop-module tab; AI answers fault codes and offers the Technical assistant', async () => {
    const r = await W.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); return [!!document.getElementById('rfTab_fworkshop'), RF.rfAiAnswer('P0420'), RF.rfAiTopics().map(x => x[0]).join(',')]; });
    if(r[0] || !/Catalyst/.test(r[1]) || !/diagnostic/.test(r[2])) throw new Error(JSON.stringify(r).slice(0, 300));
    await W.evaluate(() => RF.rfAiOpen()); await W.waitForTimeout(200);
    if(!(await W.$('#rfAiTech'))) throw new Error('no technical assistant button');
    const opts = await W.$$eval('#rfAiMode option', o => o.map(x => x.value).join(',')); if(opts !== 'rules,ollama') throw new Error('modes ' + opts);
    await W.selectOption('#rfAiMode', 'ollama'); await W.check('#rfAiConsent'); await W.fill('#rfAiInput', 'summary'); await W.click('#rfAiAsk'); await W.waitForTimeout(2500);
    const st = await W.textContent('#rfAiStatus'); if(!/built-in answer shown/.test(st)) throw new Error(st);
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
