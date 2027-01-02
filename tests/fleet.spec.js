require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://api-hq.robotikfix.com';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  const doCheck = async (P, vid, driverName, fails, km) => { await P.evaluate(v => RF.dailyCheck(v), vid); await P.waitForTimeout(200);
    await P.selectOption('#dcD', {label:driverName}); await P.fill('#dcK', String(km));
    const rows = await P.$$eval('[data-dci]', r => r.map(x => x.dataset.dci));
    for(const r of rows){ if(fails[r]){ await P.click(`[data-dci="${r}"] [data-dcv="Fail"]`); await P.fill(`[data-dcn="${r}"]`, fails[r]); } else await P.click(`[data-dci="${r}"] [data-dcv="Pass"]`); }
    await P.click('#dcSave'); await P.waitForTimeout(300); };
  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await R.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; window.prompt = () => 'test reason'; });
  let code = '';
  await step('HQ admin signs in and creates a fleet code', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret12'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    await c(R, '#rfTab_fleet'); await R.waitForTimeout(500); await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(800);
    await R.fill('#hfN', 'Lagos Haulage Ltd'); await c(R, '#hfNew'); await R.waitForTimeout(800);
    if(mock.pkeys.length !== 1 || mock.pkeys[0].kind !== 'fleet') throw new Error(JSON.stringify(mock.pkeys)); code = mock.pkeys[0].code;
    const txt = await R.textContent('#flHQ'); if(!txt.includes('Lagos Haulage Ltd') || !txt.includes('fleet/?k=' + code)) throw new Error(txt.slice(0, 300));
    await c(R, '[data-hfw]'); const w = await R.evaluate(() => window.__opened.pop()); if(!decodeURIComponent(w).includes('/fleet/?k=' + code)) throw new Error(w);
  });
  const F = await mk('http://localhost:8080/fleet/?k=' + code, 'FLEET');
  await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; window.prompt = () => 'test reason'; });
  await step('fleet app opens from the invite, keeps the code, opens My Business first', async () => {
    const k = await F.evaluate(() => localStorage.getItem('fleet:rf3_partner_code') || localStorage.getItem('rf3_partner_code')); if(k !== code) throw new Error('code ' + k);
    if(new URL(F.url()).search) throw new Error('code left in address bar');
    if(!(await F.isVisible('#view-sync'))) throw new Error('setup not first');
    if((await F.title()).indexOf('WakaFleet by Robotik') < 0) throw new Error(await F.title());
  });
  await step('setup asks only for company information; fleet company name shown', async () => {
    const cards = await F.$$eval('#view-sync .card', l => l.filter(x => x.offsetParent).map(x => (x.querySelector('h2') || {}).textContent).join('|'));
    if(/DOCUMENT STYLE|BUSINESS SETTINGS|LETTERHEAD|GOOGLE SHEETS|MY BUSINESS/.test(cards) || !cards.includes('COMPANY INFORMATION')) throw new Error(cards);
    if(await F.$('#rfLogoMaker, #rfBLogoMake')) throw new Error('logo maker shown');
    await F.fill('#fcName', 'Lagos Haulage Ltd'); await F.fill('#fcAddr', '12 Wharf Rd, Apapa'); await F.fill('#fcTel', '08030000001'); await c(F, '#fcSave'); await F.waitForTimeout(400);
    const h = await F.textContent('.topbar h1'); if(!h.includes('LAGOS HAULAGE LTD')) throw new Error(h);
    if(!(await F.isVisible('#view-home'))) throw new Error('not on dashboard after setup');
  });
  await step('set up fleet: 3 vehicles, 2 drivers', async () => {
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(300);
    const add = async (o) => { await c(F, '#fvAdd'); for(const [k, v] of Object.entries(o)){ const i = await F.$$eval('#rfModal [id^=rfF_]', (els, k) => { const L = [...document.querySelectorAll('#rfModal label')]; const lab = L.find(l => l.textContent.trim().startsWith(k)); return lab ? (lab.htmlFor || lab.querySelector('input,select,textarea') && lab.querySelector('input,select,textarea').id) : null; }, k); if(!i) throw new Error('no field ' + k);
      const tag = await F.$eval('#' + i, e => e.tagName); if(tag === 'SELECT') await F.selectOption('#' + i, {label:v}); else await F.fill('#' + i, String(v)); }
      await c(F, '#rfModal button:text-is("Save")'); await F.waitForTimeout(200); };
    const d30 = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), past = new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10);
    await add({'Registration no.':'kja 101 aa', 'Fleet / unit no.':'T-01', 'Make & model':'Howo 371', 'Type':'Tipper', 'Odometer now':'50000', 'Insurance expires':d30});
    await add({'Registration no.':'KJA 102 AA', 'Fleet / unit no.':'T-02', 'Make & model':'Toyota Hilux', 'Type':'Pickup', 'Odometer now':'120000', 'Vehicle licence expires':past});
    await add({'Registration no.':'KJA 103 AA', 'Fleet / unit no.':'T-03', 'Make & model':'Mack', 'Type':'Truck', 'Odometer now':'9000'});
    const vs = await F.evaluate(() => RF.Store.list('truck').map(t => t.plate).sort()); if(vs.join() !== 'KJA 101 AA,KJA 102 AA,KJA 103 AA') throw new Error(vs);
    await F.evaluate(() => { RF.Store.put('fdriver', {name:'Musa Bello', phone:'08031111111', licExp:new Date(Date.now() - 864e5).toISOString().slice(0, 10), status:'active'}); RF.Store.put('fdriver', {name:'Tunde Ade', phone:'08032222222', status:'active'}); });
    // duplicate plate refused
    await c(F, '#fvAdd'); await F.fill('#rfF_0', 'KJA 101 AA'); await c(F, '#rfModal button:text-is("Save")'); await F.waitForTimeout(200); if(!(await F.isVisible('#rfModal.on'))) throw new Error('duplicate accepted'); await F.keyboard.press('Escape'); await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  });
  await step('daily check with a defect, fuel, trips, services, costs', async () => {
    const id = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'T-01').id);
    await doCheck(F, id, 'Musa Bello', {Brakes:'Noise when braking'}, 50400); if(!(await F.isVisible('#dcSave'))) throw new Error('driver with expired licence accepted'); await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
    await doCheck(F, id, 'Tunde Ade', {Brakes:'Grinding noise front left'}, 50400);
    const chk = await F.evaluate(() => RF.Store.list('fcheck')[0]); if(!/Brakes/.test(chk.defects) || !/Grinding/.test(chk.defects) || chk.km !== 50400) throw new Error(JSON.stringify(chk));
    await F.evaluate(id => { const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); const P = RF.Store.put.bind(RF.Store);
      P('ffuel', {vehicleId:id, date:d(3), litres:200, cost:240000, km:50000, full:true}); P('ffuel', {vehicleId:id, date:d(1), litres:100, cost:120000, km:50400, full:true});
      P('fservice', {vehicleId:id, date:d(2), km:50200, type:'Routine service', vendor:'In-house', cost:85000, downtime:1});
      P('fcost', {vehicleId:id, date:d(1), category:'Tolls & parking', amount:5000}); }, id);
    // odometer going backwards is refused
    await F.evaluate(id => window.showTab('ffuel'), id); await F.waitForTimeout(200); await c(F, '#ffAdd'); await F.selectOption('#rfF_0', id); await F.fill('#rfF_4', '50'); await F.fill('#rfF_5', '60000'); await F.fill('#rfF_6', '40000'); await c(F, '#rfModal button:text-is("Save")'); await F.waitForTimeout(200);
    if(!(await F.isVisible('#rfModal.on'))) throw new Error('backwards odometer accepted'); await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
    const txt = await F.textContent('#view-ffuel'); if(!txt.includes('4.0 km/L')) throw new Error('km/L missing ' + txt.slice(0, 400));
  });
  await step('dashboard shows KPIs, alerts (expired licence, papers, defect, driver licence), charts', async () => {
    await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(400);
    const t = await F.textContent('#view-home');
    for(const s of ['Fleet performance dashboard', 'Vehicle licence expired', 'Insurance expires', 'Brakes defect — vehicle grounded', 'Driving licence expired', 'not checked today', 'SPENDING — LAST 6 MONTHS', 'MONTHLY OPERATING EXPENDITURE']) if(!t.includes(s)) throw new Error('missing ' + s);
    const al = await F.evaluate(() => RF.fleetAlerts().map(a => a.sev)); if(al[0] < 3) throw new Error('worst first ' + al);
    const bars = await F.$$eval('#view-home svg path[fill="#2a78d6"]', x => x.length); if(!bars) throw new Error('no fuel bars');
    const tip = await F.$eval('#view-home svg path title', x => x.textContent); if(!/₦|NGN|Fuel/.test(tip)) throw new Error(tip);
    await F.screenshot({path:'/tmp/fl-home.png', fullPage:true});
  });
  await step('reports: daily, weekly, monthly, annual with correct totals', async () => {
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300);
    const s = await F.evaluate(() => { const p = RF.periodOf('year'); return RF.fleetStats(p.f, p.t); });
    if(s.cost !== 240000 + 120000 + 85000 + 5000) throw new Error('cost ' + s.cost);
    if(s.km !== 400) throw new Error('km ' + s.km);  // 50000 → 50400 this year
    for(const k of ['day', 'week', 'month', 'year']){ await c(F, `[data-frp="${k}"]`); const t = await F.textContent('#view-freports'); if(!t.includes('Total spent')) throw new Error(k); }
    await c(F, '[data-frs="-1"]'); const lbl = await F.textContent('#view-freports b'); if(!/Year \d{4}/.test(lbl)) throw new Error(lbl);
    await c(F, '[data-frs="1"]'); await c(F, '[data-frp="month"]');
    await F.screenshot({path:'/tmp/fl-rep.png', fullPage:true});
  });
  await step('tyres tab works with fleet vehicles', async () => {
    await F.evaluate(() => window.showTab('fleet')); await F.waitForTimeout(300);
    const t = await F.textContent('#view-fleet'); if(!t.includes('KJA 101 AA')) throw new Error(t.slice(0, 300));
  });
  let ref = '';
  await step('fleet sends a job to Robotik Fix from the defect', async () => {
    await F.evaluate(() => window.showTab('fchecks')); await F.waitForTimeout(300); await c(F, '[data-fcrob]'); await F.waitForTimeout(400);
    if(!(await F.inputValue('#rsNotes')).includes('Grinding')) throw new Error('note not carried');
    if(await F.$eval('#rsSvc', s => s.value) !== 'repair') throw new Error('svc');
    await F.fill('#rsPh', '08030000001'); await c(F, '#rsSend'); await F.waitForTimeout(800);
    if(mock.porders.length !== 1) throw new Error('orders ' + mock.porders.length); const o = mock.porders[0]; ref = o.data.ref;
    if(o.code !== code || o.data.service !== 'repair' || !o.data.fleet || !(o.data.vehicleIds || []).length || !/KJA 101 AA/.test(o.data.vehicles)) throw new Error(JSON.stringify(o));
    const st = await F.evaluate(() => RF.Store.list('truck').find(t => t.fleetNo === 'T-01').status); if(st !== 'workshop') throw new Error('status ' + st);
    const t = await F.textContent('#view-frobotik'); if(!t.includes('Received by Robotik Fix')) throw new Error(t.slice(0, 400));
  });
  await step('drum order (refused by the old server) and an unknown service', async () => {
    const r = await F.evaluate(async () => { const a = await fetch('https://api-hq.robotikfix.com/rest/v1/rf_partner_orders', {method:'POST', headers:{'Content-Type':'application/json', apikey:'x'}, body:JSON.stringify({garage:'X', data:{service:'drum', ref:'t1'}})}); const b = await fetch('https://api-hq.robotikfix.com/rest/v1/rf_partner_orders', {method:'POST', headers:{'Content-Type':'application/json', apikey:'x'}, body:JSON.stringify({garage:'X', data:{service:'hack', ref:'t2'}})}); return [a.status, b.status]; });
    if(r[0] >= 300 || r[1] < 400) throw new Error(r); mock.porders.shift();
  });
  await step('HQ sees the fleet job, moves it to in progress with a note', async () => {
    await c(R, '#rfTab_partners'); await R.waitForTimeout(800); if((await R.textContent('#view-partners')).includes('Lagos Haulage')) throw new Error('fleet job shown under partner garages');
    await c(R, '#rfTab_fleet'); await R.waitForTimeout(300); await c(R, '[data-seg=fleet][data-k=jobs]'); await R.waitForTimeout(800);
    const row = R.locator('#view-fleet .rf-row', {hasText:'Lagos Haulage'}); const t = await row.textContent(); if(!t.includes('Fleet') || !t.includes('Repair') || mock.porders[0].garage !== 'Lagos Haulage Ltd') throw new Error(t);
    await row.locator('[data-to=accepted]').click(); await R.waitForTimeout(500);
    await R.locator('#view-fleet .rf-row', {hasText:'Lagos Haulage'}).locator('[data-to="picked up"]').click(); await R.waitForTimeout(500);
    await R.locator('#view-fleet .rf-row', {hasText:'Lagos Haulage'}).locator('[data-to="in progress"]').click(); await R.waitForTimeout(500);
    await R.locator('#view-fleet .rf-row', {hasText:'Lagos Haulage'}).locator('[data-pnote]').click(); await R.waitForTimeout(200); await R.fill('#ptIn', 'Brake pads ordered, ready Thursday'); await c(R, '#ptOk'); await R.waitForTimeout(500);
    if(mock.porders[0].status !== 'in progress' || mock.porders[0].hq_note !== 'Brake pads ordered, ready Thursday') throw new Error(JSON.stringify(mock.porders[0]));
  });
  await step('HQ sends a quote; fleet sees stage + note, approves the quote', async () => {
    await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(700); await c(R, '[data-hfq]'); await R.waitForTimeout(200);
    await R.selectOption('#fqO', ref); await R.fill('[data-fql="0"][data-k=desc]', 'Front brake pads'); await R.fill('[data-fql="0"][data-k=price]', '45000'); await c(R, '#fqAdd');
    await R.fill('[data-fql="1"][data-k=desc]', 'Labour'); await R.fill('[data-fql="1"][data-k=qty]', '2'); await R.fill('[data-fql="1"][data-k=price]', '10000'); await c(R, '#fqSend'); await R.waitForTimeout(600);
    if(mock.pquotes.length !== 1 || mock.pquotes[0].data.total !== 65000 || mock.pquotes[0].order_ref !== ref) throw new Error(JSON.stringify(mock.pquotes));
    await F.evaluate(() => { window.showTab('frobotik'); }); await F.waitForTimeout(200); await c(F, '[data-seg=frobotik][data-k=jobs]'); await F.waitForTimeout(800);
    const t = await F.textContent('#view-frobotik'); if(!t.includes('Work in progress') || !t.includes('Brake pads ordered, ready Thursday')) throw new Error(t.slice(0, 500));
    await c(F, '[data-seg=frobotik][data-k=quotes]'); await F.waitForTimeout(800); const q = await F.textContent('#view-frobotik'); if(!q.includes('Front brake pads') || !q.includes('65,000')) throw new Error(q.slice(0, 500));
    await c(F, '[data-qa]'); await F.fill('#apN', 'Femi Ojo'); await F.selectOption('#apL', {index:0}); await F.check('#apOk'); await c(F, '#apGo'); if(!(await F.isVisible('#apGo'))) throw new Error('supervisor (50k) approved a 65k quote'); await F.selectOption('#apL', {index:1}); await c(F, '#apGo'); await F.waitForTimeout(800);
    if(mock.pquotes[0].status !== 'approved' || mock.pquotes[0].decided_by !== 'Femi Ojo (Fleet manager)') throw new Error(JSON.stringify(mock.pquotes[0]));
    await c(R, '[data-seg=fleet][data-k=quotes]'); await R.waitForTimeout(600); const hq = await R.textContent('#flHQ'); if(!hq.includes('approved by Femi Ojo (Fleet manager)')) throw new Error(hq.slice(0, 300));
  });
  await step('invoice & balance show in the fleet app; add to vehicle costs', async () => {
    Object.assign(mock.porders[0], {invoice_no:'INV-0099', invoice_total:65000, invoice_paid:20000, status:'ready'});
    await c(F, '[data-seg=frobotik][data-k=invoices]'); await F.waitForTimeout(800);
    const t = await F.textContent('#view-frobotik'); if(!t.includes('INV-0099') || !t.includes('45,000')) throw new Error(t.slice(0, 500));
    await c(F, '[data-rinv]'); await F.waitForTimeout(200); await c(F, '#aiSave'); await F.waitForTimeout(300); if(!(await F.textContent('#view-frobotik')).includes('in vehicle costs')) throw new Error('not shown as allocated');
    const s = await F.evaluate(() => RF.Store.list('fservice').find(x => x.ref === 'INV-0099')); if(!s || s.vendor !== 'Robotik Fix' || s.cost !== 65000 || s.type !== 'Brakes' && s.type !== 'Repair') throw new Error(JSON.stringify(s));
  });
  await step('fleet shares service reminders; HQ sees them', async () => {
    await F.evaluate(() => { const t = RF.Store.list('truck').find(x => x.fleetNo === 'T-02'); RF.Store.put('fservice', {vehicleId:t.id, date:new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10), km:105000, type:'Routine service', items:['oil'], baseline:true, cost:0}); });
    await c(F, '[data-seg=frobotik][data-k=due]'); await F.waitForTimeout(600); await F.click('#rdShare'); await F.waitForTimeout(1000);
    const d = mock.fdue.get(code); if(!d || !d.data.some(x => x.plate === 'KJA 102 AA' && x.state === 'overdue')) throw new Error(JSON.stringify(d));
    if(JSON.stringify(d.data).includes('Musa') || JSON.stringify(d.data).includes('0803')) throw new Error('shared personal data');
    await c(R, '[data-seg=fleet][data-k=due]'); await R.waitForTimeout(600); const t = await R.textContent('#flHQ'); if(!t.includes('KJA 102 AA')) throw new Error(t.slice(0, 300));
    await F.screenshot({path:'/tmp/fl-rob.png', fullPage:true});
  });
  await step('switched-off code is refused in the fleet app', async () => {
    mock.pkeys[0].active = false; await c(F, '[data-seg=frobotik][data-k=jobs]'); await F.waitForTimeout(800);
    const t = await F.textContent('#view-frobotik'); if(!t.includes('not active')) throw new Error(t.slice(0, 300)); mock.pkeys[0].active = true;
  });
  await step('fleet credit set by HQ shows in the fleet app', async () => {
    await R.evaluate(() => RF.Store && RF.Store.put('pcredit', {id:'pc_lagos_haulage_ltd', garage:'Lagos Haulage Ltd', on:true, limit:500000, days:30}));
    await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(800); if(mock.pkeys[0].credit_limit !== 500000 || mock.pkeys[0].credit_days !== 30) throw new Error(JSON.stringify(mock.pkeys[0]));
    await c(F, '[data-seg=frobotik][data-k=invoices]'); await F.waitForTimeout(800); const t = await F.textContent('#view-frobotik'); if(!t.includes('500,000')) throw new Error(t.slice(0, 400));
  });
  await step('global garage app: Fleet tab off until switched on', async () => {
    const G = await mk('http://localhost:8080/garage/', 'GARAGE'); const vis = () => G.$$eval('.tabs button', x => x.filter(e => e.offsetParent).map(e => e.textContent).join('|'));
    if((await vis()).includes('Fleet')) throw new Error(await vis());
    await G.evaluate(() => window.showTab('sync')); await G.waitForTimeout(300); await c(G, '#rfModFleet'); await G.waitForTimeout(300); if(!(await vis()).includes('Fleet')) throw new Error('not switched on');
    await c(G, '#rfModFleet'); await G.waitForTimeout(300); if((await vis()).includes('Fleet')) throw new Error('not switched off');
  });
  await step('fleet edition is a separate app (own storage)', async () => {
    const k = await F.evaluate(() => [Object.keys(localStorage).includes('fleet:rf3_partner_code'), Object.keys(localStorage).includes('rf3_partner_code')]); if(!k[0] || k[1]) throw new Error(k);
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
