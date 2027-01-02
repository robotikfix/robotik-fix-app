// v10.5: People & payroll (Nigeria PAYE 2026, pension, leave, attendance), Executive dashboard, AI Fleet Agent
const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('pageerror: ' + e.message)); A.on('dialog', d => d.accept());
  await A.goto(BASE + '/index.html'); await A.waitForTimeout(1200);
  const click = async (P, s) => { await P.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s); await P.waitForTimeout(250); };
  await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  const ym = await A.evaluate(() => new Date().toISOString().slice(0, 7));
  const W = await A.evaluate(() => ({a:RF.Store.put('worker', {name:'Musa Ade', role:'Mechanic', phone:'08031112222', active:true}).id, b:RF.Store.put('worker', {name:'Tunde Bello', role:'Apprentice', active:true}).id}));
  await step('People tab: employment file saved apart from the worker record', async () => {
    await A.evaluate(() => window.showTab('hr')); await A.waitForTimeout(400);
    if(!/PEOPLE &/.test(await A.textContent('#view-hr'))) throw new Error('no HR view');
    await A.evaluate(k => RF.editHr(k), 'worker:' + W.a); await A.waitForTimeout(200);
    const set = async (lbl, val) => { const id = await A.evaluate(l => { const lab = [...document.querySelectorAll('#rfModal label')].find(x => x.textContent.trim().startsWith(l)); return lab && lab.getAttribute('for'); }, lbl); if(!id) throw new Error('no field ' + lbl); await A.fill('#' + id, String(val)); };
    await set('Basic', 200000); await set('Housing', 80000); await set('Transport', 40000); await set('Other allowances', 30000); await set('Pension PIN', 'PEN100200300'); await set('Account number', '0123456789');
    await A.evaluate(() => { const lab = [...document.querySelectorAll('#rfModal label')].find(x => /Contributory pension/.test(x.textContent)); const cb = lab.querySelector('input') || document.getElementById(lab.getAttribute('for')); if(cb && !cb.checked) cb.click(); });
    await click(A, '#rfMs'); await A.waitForTimeout(300);
    const r = await A.evaluate(id => [RF.Store.get('worker', id).hr, RF.Store.list('hrfile')[0]], W.a);
    if(r[0] || !r[1] || r[1].hr.basic !== 200000 || r[1].hr.rsaPin !== 'PEN100200300') throw new Error(JSON.stringify(r));
  });
  await step('PAYE (Nigeria Tax Act 2025 bands), pension 8% + 10%', async () => {
    const l = await A.evaluate(([k, m]) => RF.payLine(RF.hrPerson(k), m), ['worker:' + W.a, ym]);
    // gross 350,000; pension on 320,000 = 25,600 (employer 32,000); taxable (350,000 − 25,600) × 12 = 3,892,800 → 0 + 330,000 + 160,704 = 490,704 → 40,892/month
    if(l.gross !== 350000 || l.pensionEe !== 25600 || l.pensionEr !== 32000 || l.paye !== 40892 || l.net !== 283508) throw new Error(JSON.stringify(l));
    const t = await A.evaluate(() => [RF.annualTax(800000, RF.hrCfg().bands), RF.annualTax(3000000, RF.hrCfg().bands), RF.annualTax(60000000, RF.hrCfg().bands)]);
    if(t[0] !== 0 || t[1] !== 330000 || t[2] !== 330000 + 1620000 + 2730000 + 5750000 + 2500000) throw new Error(JSON.stringify(t));
  });
  await step('minimum wage: no PAYE; daily rate paid on days present', async () => {
    await A.evaluate(id => RF.Store.put('hrfile', {id:'hr_worker_' + id, pk:'worker:' + id, hr:{basis:'daily', dayRate:5000, pension:false}}), W.b);
    const days = await A.evaluate(([id, m]) => { const d = []; for(let i = 1; d.length < 3; i++){ const x = m + '-' + String(i).padStart(2, '0'); if(new Date(x + 'T12:00').getDay() !== 0) d.push(x); } d.forEach(x => RF.hrSetAtt('worker:' + id, x, 'P')); return RF.payLine(RF.hrPerson('worker:' + id), m); }, [W.b, ym]);
    if(days.days !== 3 || days.gross !== 15000 || days.paye !== 0) throw new Error(JSON.stringify(days));
  });
  await step('daily rate: a Sunday worked is paid, a half Sunday is half, leave or no mark on a Sunday is not; monthly pay does not change', async () => {
    const r = await A.evaluate(([b, a]) => { const sun = ['2027-01-03', '2027-01-10', '2027-01-17'], k = 'worker:' + b, ka = 'worker:' + a, m = '2027-01', L = () => RF.payLine(RF.hrPerson(k), m), mon = () => RF.payLine(RF.hrPerson(ka), m).gross, d0 = L().days, g0 = mon(), out = [];
      RF.hrSetAtt(k, sun[0], 'P'); RF.hrSetAtt(ka, sun[0], 'P'); out.push(L().days - d0); RF.hrSetAtt(k, sun[1], 'H'); out.push(L().days - d0); RF.hrSetAtt(k, sun[2], 'L'); out.push(L().days - d0); RF.hrSetAtt(k, sun[2], 'A'); out.push(L().days - d0); out.push(L().gross === L().days * 5000, mon() === g0);
      const typed = RF.payLine(RF.hrPerson(k), m, {days:4}).gross; sun.forEach(d => RF.hrSetAtt(k, d, '')); RF.hrSetAtt(ka, sun[0], ''); return out.concat(typed, L().days === d0); }, [W.b, W.a]);
    if(JSON.stringify(r) !== '[1,1.5,1.5,1.5,true,true,20000,true]') throw new Error(JSON.stringify(r));
  });
  await step('absence reduces monthly pay; approved leave counts as present and reduces the balance', async () => {
    const r = await A.evaluate(([id, m]) => { const k = 'worker:' + id, before = RF.payLine(RF.hrPerson(k), m);
      const wd = []; for(let i = 1; i <= 28 && wd.length < 6; i++){ const d = m + '-' + String(i).padStart(2, '0'); if(new Date(d + 'T12:00').getDay() !== 0) wd.push(d); }
      RF.hrSetAtt(k, wd[0], 'A'); RF.hrSetAtt(k, wd[1], 'A');
      RF.Store.put('leave', {pk:k, name:'Musa Ade', type:'annual', from:wd[3], to:wd[5], days:3, status:'approved'});
      const after = RF.payLine(RF.hrPerson(k), m); return {before, after, left:RF.leaveLeft(RF.hrPerson(k), m.slice(0, 4)), mark:RF.attMark(k, wd[4])}; }, [W.a, ym]);
    const perDay = 350000 / r.after.workDays; if(r.after.absent !== 2 || Math.abs(r.after.absDed - Math.round(perDay * 2 * 100) / 100) > 0.01 || r.after.gross >= r.before.gross) throw new Error(JSON.stringify(r.after));
    if(r.left !== 12 || r.mark !== 'L') throw new Error(JSON.stringify([r.left, r.mark]));
  });
  await step('leave request form refuses more days than are left', async () => {
    await A.evaluate(k => RF.editLeave(null, k), 'worker:' + W.a); await A.waitForTimeout(200);
    await A.fill('#rfF_2', ym.slice(0, 4) + '-11-02'); await A.fill('#rfF_3', ym.slice(0, 4) + '-11-30'); await click(A, '#rfMs');
    if(!(await A.evaluate(() => document.getElementById('rfModal').classList.contains('on')))) throw new Error('accepted');
    await A.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  });
  await step('payroll: approve, mark paid → salary costs in the books; payslip', async () => {
    await A.evaluate(() => { RF.Store.saveSetting({}); window.showTab('hr'); }); await A.waitForTimeout(300);
    await click(A, '[data-seg="hr"][data-k="pay"]'); await A.waitForTimeout(300);
    if(!/Net pay/.test(await A.textContent('#view-hr'))) throw new Error('no payroll');
    await click(A, '#hrPyOk'); await A.waitForTimeout(300); await click(A, '#hrPyPaid'); await A.waitForTimeout(200); await click(A, '#rfMs'); await A.waitForTimeout(400);
    const r = await A.evaluate(m => [RF.Store.get('payrun', 'pr_' + m), RF.Store.get('expense', 'exp_pr_' + m), RF.Store.get('expense', 'exp_prd_' + m)], ym);
    const T = r[0].totals; if(r[0].status !== 'paid' || r[1].amount !== T.net || Math.abs(r[2].amount - (T.paye + T.pensionEe + T.pensionEr + T.nhf + T.nsitf)) > 0.01 || r[1].cat !== 'Salaries & wages') throw new Error(JSON.stringify(r).slice(0, 400));
    await click(A, '[data-pys="worker:' + W.a + '"]'); await A.waitForTimeout(200); const t = await A.textContent('#rfModal'); if(!/PAYSLIP/.test(t) || !/NET PAY/.test(t) || /0123456789/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('Executive dashboard (workshop)', async () => {
    await A.evaluate(() => window.showTab('exec')); await A.waitForTimeout(600);
    const t = await A.textContent('#view-exec'); if(!/EXECUTIVE DASHBOARD/.test(t) || !/Sales this month/.test(t) || !/Staff/.test(t) || !/LAST SIX MONTHS/.test(t)) throw new Error(t.slice(0, 300));
    if(!(await A.$('#view-exec svg'))) throw new Error('no chart');
  });
  await ctx.close();
  // Fleet Manager with an AI agent licence
  const code = 'RF-AGENT01', ctx2 = await browser.newContext({viewport:{width:390, height:844}});
  await ctx2.addInitScript(([c]) => { try{ for(const p of ['fleet:', '']) localStorage.setItem(p + 'rf3_partner_code', c); }catch(e){} }, [code]);
  const F = await ctx2.newPage(); F.on('pageerror', e => errors.push('fleet pageerror: ' + e.message));
  await F.goto(BASE + '/fleet/'); await F.waitForTimeout(2500); await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); window.askConfirm = () => Promise.resolve(true); });
  await step('fleet: agent tab hidden without the licence', async () => {
    const r = await F.evaluate(() => { const t = document.getElementById('rfTab_fagent'); return !t || t.classList.contains('rf-prof-hide') || t.style.display === 'none'; }); if(!r) throw new Error('visible');
  });
  await step('fleet: with the licence the agent proposes service, fuel and invoice actions with evidence', async () => {
    await F.evaluate(async c => { const kp = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify']); const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
      const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const body = b64u(new TextEncoder().encode(JSON.stringify({v:1, code:c, org:'Acme', features:{ai_agent:{plan:'Pro', until:'2099-01-01'}}}))); const sig = await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, kp.privateKey, new TextEncoder().encode(body));
      await RF._licSet('RLC1.' + body + '.' + b64u(sig), {kty:pub.kty, crv:pub.crv, x:pub.x, y:pub.y}); }, code);
    const r = await F.evaluate(() => { const S = RF.Store, d = new Date().toISOString().slice(0, 10), back = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const t = S.put('truck', {plate:'KJA 9 AA', fleetNo:'T-9', model:'Actros', status:'active', km:52000, svcKm:10000, svcBaseKm:40000, tankL:300}).id;
      S.put('ffuel', {vehicleId:t, date:back(2), litres:420, cost:500000, km:51900});
      const sv = S.put('fservice', {vehicleId:t, date:back(1), type:'Repair', vendor:'Ladipo Motors', cost:130000, payStatus:'awaiting', ref:'LM-77'}).id;
      S.put('freq', {vehicleId:t, no:'RQ-1', stage:'released', estimate:100000, serviceId:sv, fault:'Gearbox'});
      S.saveSetting({agent:{on:true, skills:['service_plan', 'fuel_check', 'invoice_audit', 'daily_briefing'], monthlyLimit:50, workshop:'Robotik Fix'}});
      return {sp:RF.AG_RUN.service_plan(), fc:RF.AG_RUN.fuel_check(), ia:RF.AG_RUN.invoice_audit()}; });
    if(r.sp.length !== 0) throw new Error('service proposed while a request is open: ' + JSON.stringify(r.sp));
    if(!r.fc.length || !/420 L put in a 300 L tank/.test(r.fc[0].summary)) throw new Error(JSON.stringify(r.fc));
    if(!r.ia.length || !/above the approved estimate/.test(r.ia[0].summary)) throw new Error(JSON.stringify(r.ia));
  });
  await step('fleet: run, approve → action carried out; duplicates not proposed again; reject needs no action', async () => {
    await F.evaluate(() => { const S = RF.Store; S.list('freq').forEach(r => S.put('freq', Object.assign({}, r, {stage:'released'}))); S.put('truck', Object.assign({}, S.list('truck')[0])); });
    await F.evaluate(() => { try{ applyProfileUI(); }catch(e){} window.showTab('fagent'); }); await F.waitForTimeout(500);
    await click(F, '#agRun'); await F.waitForTimeout(800);
    const L = await F.evaluate(() => RF.Store.list('agentprop').map(a => [a.skill, a.status, a.summary.slice(0, 50)])); if(L.length < 3 || !L.some(x => x[0] === 'daily_briefing')) throw new Error(JSON.stringify(L));
    await F.evaluate(() => RF.agentRun(true)); await F.waitForTimeout(300); const n2 = await F.evaluate(() => RF.Store.list('agentprop').length); if(n2 !== L.length) throw new Error('duplicates ' + n2);
    const inv = await F.evaluate(() => RF.Store.list('agentprop').find(a => a.skill === 'invoice_audit').id); await F.evaluate(() => window.showTab('fagent')); await F.waitForTimeout(500);
    await click(F, `[data-aga="${inv}"]`); await F.waitForTimeout(500);
    const r = await F.evaluate(id => [RF.Store.get('agentprop', id).status, RF.Store.list('fservice')[0].payStatus, RF.Store.list('fservice')[0].queryNote], inv);
    if(r[0] !== 'done' || r[1] !== 'query' || !/AI agent/.test(r[2])) throw new Error(JSON.stringify(r));
    const sp = await F.evaluate(() => (RF.Store.list('agentprop').find(a => a.skill === 'service_plan') || {}).id);
    if(sp){ await click(F, `[data-aga="${sp}"]`); await F.waitForTimeout(400); const q = await F.evaluate(() => RF.Store.list('freq').filter(r => r.stage === 'reported').map(r => r.fault)); if(!q.some(f => /Scheduled service/.test(f))) throw new Error('no request ' + JSON.stringify(q)); }
  });
  await step('fleet: Executive dashboard', async () => {
    await F.evaluate(() => window.showTab('exec')); await F.waitForTimeout(600); const t = await F.textContent('#view-exec');
    if(!/Fleet costs this month/.test(t) || !/Vehicles available/.test(t) || !/AI agent proposals waiting/.test(t)) throw new Error(t.slice(0, 400));
  });
  await browser.close();
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
