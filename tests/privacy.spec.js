const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const { fork, execSync } = require('child_process'); try{ execSync('pkill -f "mock-supabase.js$"'); }catch(e){}
const fcProc = fork(__dirname + '/mock-supabase.js', [], {env:Object.assign({}, process.env, {PORT:'54322', FC:'1'}), stdio:'ignore'});
const FC = 'https://fleetcloudtest.supabase.co', REG = 'RFC-0123456789ABCDEF01234567';
const HQ = 'https://api-hq.robotikfix.com';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  await ctx.route(FC + '/**', async route => { const r = route.request(); const u = r.url().replace(FC, 'http://localhost:54322');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  await new Promise(ok => setTimeout(ok, 800));
  const fcHttp = async (path, body, token) => { const r = await fetch('http://localhost:54322' + path, {method:body ? 'POST' : 'GET', headers:Object.assign({'Content-Type':'application/json', apikey:'x'}, token ? {Authorization:'Bearer ' + token} : {}), body:body ? JSON.stringify(body) : undefined}); const t = await r.text(); try{ return JSON.parse(t); }catch(e){ return t; } };
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('console', m => { if(m.type() === 'warning') console.log(tag, 'WARN', m.text().slice(0, 600)); }); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };


  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await R.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  let code = '';
  await step('Robotik Fix: create a fleet code and open the Fleet Cloud', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret12'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    await c(R, '#rfTab_fleet'); await R.waitForTimeout(300); await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(900);
    await R.fill('#hfN', 'Lagos Haulage Ltd'); await c(R, '#hfNew'); await R.waitForTimeout(900); code = mock.pkeys[0].code;
    if(!(await R.isVisible('#fcPanel'))) throw new Error('no Fleet Cloud panel');
    await R.fill('#fcU', FC); await R.fill('#fcK', 'sb_secret_abcdefghijklmnopqrstuvwxyz'); await c(R, '#fcSave'); await R.waitForTimeout(300);
    if(mock.pub.has && mock.pub.has('fleet_cloud')) throw new Error('secret key accepted');
    await R.fill('#fcK', 'sb_publishable_fleetcloud_0123456789abcdef'); await R.fill('#fcR', REG); await c(R, '#fcSave'); await R.waitForTimeout(1500);
    const pubv = mock.pub.get('fleet_cloud'); if(!pubv || pubv.value.url !== FC || JSON.stringify(pubv.value).includes('RFC-')) throw new Error('not published (or registration key leaked): ' + JSON.stringify(pubv));
    const st = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:code}); if(st !== 'available') throw new Error('code not activated: ' + st);
    const t = await R.textContent('#fcPanel'); if(!t.includes('waiting for owner')) throw new Error(t.slice(0, 300));
  });
  await step('a new code made later is activated automatically', async () => {
    await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(800); await R.fill('#hfN', 'Ikeja Logistics'); await c(R, '#hfNew'); await R.waitForTimeout(1500);
    const c2 = mock.pkeys.find(k => k.garage === 'Ikeja Logistics').code; const st = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:c2}); if(st !== 'available') throw new Error(st);
  });
  const F = await mk('http://localhost:8080/fleet/?k=' + code, 'OWNER');
  await F.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await step('fleet owner: company details, a vehicle saved on the phone, then “Create my fleet account”', async () => {
    await F.evaluate(() => { const n = document.querySelector('#rfFleetCo #fcName'); if(n) n.value = 'Lagos Haulage Ltd'; const a = document.querySelector('#rfFleetCo #fcAddr'); if(a) a.value = 'Apapa'; document.querySelector('#rfFleetCo #fcSave').click(); });
    await F.waitForTimeout(500);
    await F.evaluate(() => RF.Store.put('truck', {plate:'KJA 777 AA', fleetNo:'T-07', type:'Truck', status:'active', km:1000, addedKm:1000}));
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(800);
    if(!(await F.isVisible('#fcCreate'))) throw new Error('no Create my fleet account (card: ' + (await F.textContent('#rfFleetCloud').catch(() => 'none')).slice(0, 200) + ')');
    await F.fill('#fcYou', 'Femi Ojo'); await F.fill('#fcLogin', 'femi@lagoshaulage.com'); await F.fill('#fcPw', 'fleet123'); await F.fill('#fcPw2', 'fleet123');
    await c(F, '#fcCreate'); if(!/Tick the box/.test(await F.textContent('#fcMsg'))) throw new Error('created without agreeing');
    await F.check('#fcAgree'); await c(F, '#fcCreate'); await F.waitForTimeout(3500);
    const st = await F.evaluate(() => [0, JSON.parse(localStorage.getItem('fleet:rf3_me') || localStorage.getItem('rf3_me') || 'null')]);
    const me = st[1]; if(!me || me.role !== 'admin' || !me.active) throw new Error('not admin: ' + JSON.stringify(st));
    const t = await F.textContent('#rfFleetCloud'); if(!t.includes('Connected') || !t.includes('Lagos Haulage Ltd')) throw new Error(t.slice(0, 300));
    const used = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:code}); if(used !== 'used') throw new Error('code still ' + used);
  });
  await step('Setup shows Privacy & data: who can see the records, policy links, terms accepted', async () => {
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(800);
    const t = (await F.textContent('#rfPriv')).replace(/\s+/g, ' ');
    if(!/Other companies in the Robotik Fleet Cloud can never see them/.test(t) || !/receives only what you send/.test(t) || !/Terms accepted on/.test(t)) throw new Error(t.slice(0, 600));
    const links = await F.$$eval('#rfPriv a', a => a.map(x => x.getAttribute('href')).join(',')); if(links !== '../legal/privacy.html,../legal/terms.html,../legal/cookies.html') throw new Error(links);
  });
  await step('sharing with Robotik Fix is a switch, off by default', async () => {
    if(await F.isChecked('#pvShare')) throw new Error('on by default'); await F.check('#pvShare'); await F.waitForTimeout(500);
    if(!(await F.evaluate(() => RF.Store.setting().fleetShareDue))) throw new Error('not saved');
    await F.uncheck('#pvShare'); await F.waitForTimeout(400); if(await F.evaluate(() => RF.Store.setting().fleetShareDue)) throw new Error('not off');
  });
  await step('driver privacy notice and the date it was given', async () => {
    const h = await F.evaluate(() => RF.driverNoticeHtml()); if(!/Nigeria Data Protection Act 2023/.test(h) || !/Lagos Haulage/.test(h)) throw new Error(h.slice(0, 200));
    const n = await F.evaluate(() => { const d = RF.Store.put('fdriver', {name:'Tayo Ade', licExp:'2030-01-01'}); return d.id; });
    await F.evaluate(id => { window.showTab('fdrivers'); }, n); await F.waitForTimeout(300);
    await F.evaluate(id => RF.editDriver(id), n); await F.waitForTimeout(300); await F.fill('#edNotice', '2026-12-01'); await F.click('#rfMs'); await F.waitForTimeout(500);
    const d = await F.evaluate(id => RF.Store.get('fdriver', id), n); if(d.noticeDate !== '2026-12-01') throw new Error(JSON.stringify(d));
  });
  await step('retention: old records erased in the cloud, former driver anonymised and history removed', async () => {
    const ids = await F.evaluate(() => { const S = RF.Store, old = new Date(Date.now() - 8 * 365 * 864e5).toISOString().slice(0, 10), v = S.list('truck')[0];
      const f = S.put('ffuel', {vehicleId:v.id, date:old, litres:20, cost:5000}); const d = S.put('fdriver', {name:'Gone Driver', status:'left', leftOn:'2024-01-01', phone:'0809', licNo:'LIC1'});
      S.put('fcheck', {vehicleId:v.id, driverId:d.id, driverName:'Gone Driver', date:'2026-01-02', defects:''}); return {f:f.id, d:d.id}; });
    await F.waitForTimeout(1500); await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(800);
    const p = await F.evaluate(() => { const P = RF.retentionPlan(); return [P.old.length, P.left.length]; }); if(p[0] < 1 || p[1] !== 1) throw new Error(JSON.stringify(p));
    await F.click('#pvApply'); await F.waitForTimeout(2500);
    const st = await fcHttp('/__fc'); if(st.erased < 1 || !st.histErased.includes(ids.d)) throw new Error(JSON.stringify(st));
    const d = await F.evaluate(id => RF.Store.get('fdriver', id), ids.d); if(!/^Former driver/.test(d.name) || d.phone || d.licNo) throw new Error(JSON.stringify(d));
    const left = await F.evaluate(id => RF.Store.get('ffuel', id), ids.f); if(left) throw new Error('fuel still on phone');
    const chk = await F.evaluate(id => RF.Store.list('fcheck').find(c => c.driverId === id).driverName, ids.d); if(!/Former driver/.test(chk)) throw new Error(chk);
  });
  await step('Fleet Cloud photos are shown with signed links', async () => {
    await fcHttp('/__fcprivate', {});
    await F.evaluate(FC => { const i = document.createElement('img'); i.id = 'tImg'; i.src = FC + '/storage/v1/object/public/rf-media/f-1/jobs/x/a.jpg'; document.body.appendChild(i); }, FC); await F.waitForTimeout(1200);
    const src = await F.getAttribute('#tImg', 'src'); if(!/\/object\/sign\/rf-media\/f-1\/jobs\/x\/a\.jpg\?token=/.test(src)) throw new Error(src);
    const h = await F.evaluate(FC => RF.signHtml('<img src="' + FC + '/storage/v1/object/public/rf-media/f-1/jobs/x/b.jpg">'), FC); if(!/object\/sign/.test(h)) throw new Error(h);
  });
  await step('unsent changes made by another login on this phone are never sent into this company', async () => {
    const r = await F.evaluate(async () => { const db = await new Promise((ok, no) => { const q = indexedDB.open('rf3_team_cache', 1); q.onsuccess = () => ok(q.result); q.onerror = no; });
      await new Promise(ok => { const tx = db.transaction('outbox', 'readwrite'); tx.objectStore('outbox').put({id:'foreign1', kind:'truck', data:{plate:'OTHER COMPANY'}, deleted:false, _owner:'someone-else@https://x'}); tx.oncomplete = ok; });
      await RF.Cloud.flush(); const mine = await RF.Cloud.myOutbox(); const rows = await RF.Cloud.rest('GET', 'rf_records?select=id');
      const still = await new Promise(ok => { const tx = db.transaction('outbox'); const g = tx.objectStore('outbox').get('foreign1'); g.onsuccess = () => ok(!!g.result); });
      return {sent:rows.some(x => x.id === 'foreign1'), mine:mine.some(x => x.id === 'foreign1'), still}; });
    if(r.sent || r.mine || !r.still) throw new Error(JSON.stringify(r));
  });
  await step('export everything', async () => {
    const [dl] = await Promise.all([F.waitForEvent('download', {timeout:5000}).catch(() => null), F.click('#pvExport')]);
    if(!dl) throw new Error('no download');
  });
  await step('dashboard leads with actions and four headline numbers', async () => {
    await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(800);
    const t = (await F.textContent('#view-home')).replace(/\s+/g, ' ');
    if(!/thing|Everything is in order|Nothing urgent/.test(t) || (await F.$$('.fl-hk')).length !== 4 || !(await F.$('.fl-more'))) throw new Error(t.slice(0, 400));
    if(await F.evaluate(() => document.querySelector('.fl-more').open)) throw new Error('details open by default');
  });
  await step('close the account: wrong name refused; then everything deleted and the phone signed out', async () => {
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(800);
    await F.click('#pvClose'); await F.waitForTimeout(300); await F.fill('#ptIn', 'Wrong Name'); await F.click('#ptOk'); await F.waitForTimeout(500);
    if((await fcHttp('/__fc')).closed) throw new Error('closed with wrong name');
    await F.click('#pvClose'); await F.waitForTimeout(300); await F.fill('#ptIn', 'Lagos Haulage Ltd'); await F.click('#ptOk'); await F.waitForTimeout(2500);
    const st = await fcHttp('/__fc'); if(!st.closed || st.records !== 0 || st.users !== 0) throw new Error(JSON.stringify(st));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); fcProc.kill(); process.exit(errors.length ? 1 : 0);
})();
