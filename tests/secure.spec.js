const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  const mk = async (tag, start) => {
    const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
    await ctx.addInitScript(s => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_start', s); }, start || 'doc');
    const p = await ctx.newPage(); p.reqs = [];
    p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    p.on('request', r => p.reqs.push(r.method() + ' ' + r.url()));
    p.on('dialog', d => d.accept());
    await p.goto(APP); await p.waitForTimeout(700); return p;
  };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const signup = async (p, name, email, shared) => {
    await c(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await c(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await c(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123');
    if(shared) await p.check('#rfLoginShared');
    await c(p, '#rfLoginGo'); await p.waitForTimeout(1200);
  };
  const A = await signup.call(null, await (async () => { const p = await mk('ADMIN'); global.A = p; return p; })(), 'Boss', 'boss@x.com', true) || global.A;
  await step('shared device keeps sign-in out of localStorage', async () => {
    const s = await A.evaluate(() => ({ls:!!localStorage.getItem('rf3_team_session'), ss:!!sessionStorage.getItem('rf3_team_session'), flag:localStorage.getItem('rf3_shared_device')}));
    if(s.ls || !s.ss || s.flag !== '1') throw new Error(JSON.stringify(s));
    if(await A.isVisible('#rfLogin')) throw new Error('not signed in');
  });
  await step('CSP + SRI present', async () => { const h = await A.content(); if(!h.includes('Content-Security-Policy') || !h.includes('integrity="sha512-GsLl')) throw new Error('missing'); });
  await A.evaluate(() => RF.Store.put('item', {name:'Brake pads', costPrice:1000, sellPrice:2000})); await A.waitForTimeout(800);
  await step('secure sign-out: server logout + data removed (shared)', async () => {
    await A.evaluate(() => { showTab('system'); }); await A.waitForTimeout(400); await c(A, '[data-seg=system][data-k=security]'); await A.waitForTimeout(300);
    const t = await A.textContent('#view-system'); if(!t.includes('Shared')) throw new Error(t.slice(0, 200));
    await c(A, '#secOut'); await A.waitForTimeout(800);
    if(!A.reqs.some(r => r.includes('/auth/v1/logout'))) throw new Error('no logout call');
    const s = await A.evaluate(() => ({ss:!!sessionStorage.getItem('rf3_team_session'), items:RF.Store.list('item').length}));
    if(s.ss || s.items) throw new Error(JSON.stringify(s));
    if(!(await A.isVisible('#rfLogin'))) throw new Error('login not shown');
  });
  await step('personal device sign-in uses localStorage, data comes back', async () => {
    await A.uncheck('#rfLoginShared'); await A.fill('#rfLoginEmail', 'boss@x.com'); await A.fill('#rfLoginPw', 'secret123'); await c(A, '#rfLoginGo'); await A.waitForTimeout(1500);
    const s = await A.evaluate(() => ({ls:!!localStorage.getItem('rf3_team_session'), items:RF.Store.list('item').length}));
    if(!s.ls || s.items !== 1) throw new Error(JSON.stringify(s));
  });
  // technician
  const T = await mk('TECH'); await signup(T, 'Tunde', 'tunde@x.com', false);
  const st = mock.staff.find(s => s.email === 'tunde@x.com'); st.active = true; st.role = 'technician';
  await T.evaluate(() => { const b = document.getElementById('rfPendingCheck'); if(b && b.offsetParent) b.click(); }); await T.waitForTimeout(1500);
  await step('refused change kept for review + screen shows real data', async () => {
    await T.evaluate(() => RF.Store.put('expense', {date:'2026-11-08', cat:'Rent', amount:999999})); await T.waitForTimeout(2500);
    const r = await T.evaluate(async () => { const rej = await new Promise(res => { const o = indexedDB.open('rf3_team_cache'); o.onsuccess = () => { const tx = o.result.transaction('meta'); const g = tx.objectStore('meta').get('rejected'); g.onsuccess = () => res(g.result || []); }; }); return {rej:rej.length, kind:rej[0] && rej[0].row.kind, local:RF.Store.list('expense').length}; });
    if(r.rej !== 1 || r.kind !== 'expense' || r.local !== 0) throw new Error(JSON.stringify(r));
  });
  await step('sync problems screen lists it', async () => { await T.evaluate(() => showTab('system')); await T.waitForTimeout(700); const t = await T.textContent('#view-system'); if(!t.includes('refused') || !t.includes('Rent')) throw new Error(t.slice(0, 300)); });
  // local device: backup & restore, profit by service, turnaround
  const L = await mk('LOCAL');
  await step('full backup → restore brings records back', async () => {
    await L.evaluate(() => { RF.Store.put('item', {id:'it1', name:'Oil filter', costPrice:3000}); RF.Store.put('worker', {id:'w1', name:'Tunde', role:'Mechanic'}); });
    await L.evaluate(() => showTab('system')); await L.waitForTimeout(400); await c(L, '[data-seg=system][data-k=backup]');
    const [dl] = await Promise.all([L.waitForEvent('download'), L.click('#bkDown')]); const path = '/tmp/rf_backup.json'; await dl.saveAs(path);
    await L.evaluate(() => { RF.Store.remove('item', 'it1'); RF.Store.remove('worker', 'w1'); });
    await L.setInputFiles('#bkUp', path); await L.waitForTimeout(400); if(await L.isVisible('#confirmOk')) await c(L, '#confirmOk'); await L.waitForTimeout(500);
    const n = await L.evaluate(() => [RF.Store.list('item').length, RF.Store.list('worker').length]); if(n[0] !== 1 || n[1] !== 1) throw new Error(JSON.stringify(n));
  });
  await step('gross profit by service + turnaround', async () => {
    await L.evaluate(() => { const t = new Date().toISOString().slice(0, 10);
      RF.Store.put('labour', {name:'3D wheel alignment', cat:'Alignment & balancing', price:15000});
      setDocsLocal([{id:'i1', type:'INVOICE', docNo:'INV-1', date:t, status:'Sent', grand:21000, vat:0, parts:[{qty:2, desc:'Oil filter', price:3000}], labour:[{qty:1, desc:'3D wheel alignment', price:15000}], paymentEntries:[]},
                    {id:'j1', type:'JOB CARD', docNo:'JC-1', date:t, status:'Draft', parts:[], labour:[], paymentEntries:[]}]);
      RF.Store.put('jobtrack', {id:'jt_j1', rootId:'j1', stage:'Delivered', tech:'Tunde', deliveredAt:new Date().toISOString(), promised:t}); });
    await L.reload(); await L.waitForTimeout(800);
    await L.evaluate(() => showTab('workshop')); await L.waitForTimeout(400); await c(L, '[data-seg=workshop][data-k=jobs]'); await L.waitForTimeout(400);
    let t = await L.textContent('#view-workshop'); if(!t.includes('Gross profit by service') || !t.includes('Alignment & balancing') || !t.includes('Parts — Other')) throw new Error(t.slice(-700));
    await c(L, '[data-seg=workshop][data-k=board]'); await L.waitForTimeout(400); t = await L.textContent('#view-workshop'); if(!t.includes('Turnaround') || !t.includes('100%')) throw new Error(t.slice(-500));
  });
  await L.screenshot({path:__dirname + '/shots/sec-board.png', fullPage:true});
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); mock.srv.close();
})();
