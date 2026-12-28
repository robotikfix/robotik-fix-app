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
  await step('11.12 the registration key is locked on the device and still works after a restart', async () => {
    const all = await R.evaluate(() => JSON.stringify(localStorage)); if(all.includes(REG) || !/rf3_fleet_cloud_reg":"v1\./.test(all)) throw new Error('key readable in storage');
    let sent = ''; const on = r => { if(/rpc\/fc_overview/.test(r.url())) sent = r.postData() || ''; }; R.on('request', on);
    await R.reload(); await R.waitForTimeout(1500); await R.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; });
    await c(R, '#rfTab_fleet'); await R.waitForTimeout(300); await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(1200); R.off('request', on);
    if(!sent.includes(REG)) throw new Error('panel did not use the key: ' + sent.slice(0, 80)); const el = await R.evaluate(() => [document.getElementById('fcR').value, document.getElementById('fcR').type].join('|')); if(el !== '|password') throw new Error('key shown on screen: ' + el.length);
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
  await step('records from before joining are uploaded to the Fleet Cloud', async () => {
    await F.waitForTimeout(1500);
    const rows = await F.evaluate(async () => (await RF.Cloud.rest('GET', 'rf_records?select=id,kind,data')).filter(r => r.kind === 'truck').map(r => r.data.plate));
    if(!rows.includes('KJA 777 AA')) throw new Error('vehicle not in cloud: ' + rows);
  });
  let drvPw = '';
  await step('fleet admin creates a driver login (one-time invitation, joins this fleet only)', async () => {
    await F.evaluate(() => window.showTab('team')); await F.waitForTimeout(800); await c(F, '#view-team button[data-k="users"]'); await F.waitForTimeout(1500);
    const tt = await F.textContent('#view-team'); if(/My time clock|General workshop|Technician/i.test(tt) || !tt.includes('Create user')) throw new Error('Team tab: ' + tt.slice(0, 300));
    const bar = await F.textContent('#syncStatus'); if(!/Fleet Cloud/.test(bar) || !/Fleet admin/.test(bar)) throw new Error('status: ' + bar);
    await c(F, '#rfNewRole'); await F.waitForTimeout(300); if(await F.evaluate(() => !!document.getElementById('rlTiles') || /Home tiles/.test(document.getElementById('rfModal').textContent))) throw new Error('role editor shows workshop Home tiles ' + (await F.evaluate(() => document.getElementById('rfModal').innerHTML)).replace(/\n/g,' ').slice(0, 3000));
    const rt = await F.textContent('#rlTabs'); if(/Document|Workshop|Quick Invoice/.test(rt) || !/Vehicles/.test(rt)) throw new Error('role tabs: ' + rt);
    const lv = await F.textContent('#rlBase'); if(!/Driver/.test(lv) || /Cashier|Technician/.test(lv)) throw new Error('levels: ' + lv);
    await F.fill('#rlName', 'Night driver'); await c(F, '#rlSave'); await F.waitForTimeout(600); const nr = await F.evaluate(() => RF.Store.list('role').find(r => r.name === 'Night driver')); if(!nr || nr.base !== 'technician' || nr.tiles !== null || nr.tabs.join() !== 'fchecks,ffuel,team') throw new Error('role save: ' + JSON.stringify(nr));
    await c(F, '#rfRoleSamples'); await F.waitForTimeout(800); const roles = await F.evaluate(() => RF.Store.list('role').map(r => r.name + ':' + r.tabs.join('|'))); if(!roles.some(r => r.startsWith('Driver:fchecks')) || roles.some(r => /Front desk|Store keeper/.test(r))) throw new Error('sample roles: ' + roles);
    await c(F, '#rfNewUser'); await F.waitForTimeout(300);
    await F.fill('#rfF_0', 'Musa Driver'); await F.fill('#rfF_1', 'musa@lagoshaulage.com'); drvPw = await F.inputValue('#rfF_2');
    const opt = await F.$$eval('#rfF_3 option', o => o.map(x => [x.value, x.textContent])); const tech = opt.find(o => /^Standard driver$/i.test(o[1])) || opt[opt.length - 1]; await F.selectOption('#rfF_3', tech[0]);
    await c(F, '#rfMs'); await F.waitForTimeout(2500);
    const box = await F.textContent('#rfModal'); if(!/can now sign in/.test(box) || !/Robotik Fleet Cloud/.test(box)) throw new Error(box.slice(0, 300));
  });
  await step('driver on another phone: open the app, Sign in, sees the fleet', async () => {
    const ctx2 = await browser.newContext({viewport:{width:390, height:844}});
    for(const [base, port] of [[HQ, 54321], [FC, 54322]]) await ctx2.route(base + '/**', async route => { const r = route.request(); const u = r.url().replace(base, 'http://localhost:' + port);
      const resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
    const D = await ctx2.newPage(); D.on('pageerror', e => errors.push('DRIVER pageerror: ' + e.message));
    await D.goto('http://localhost:8080/fleet/'); await D.waitForTimeout(1500);
    if(!(await D.isVisible('#twLogin'))) throw new Error('no test-drive screen with Sign in for drivers'); await D.click('#twLogin'); await D.waitForTimeout(800); await D.click('#fcSignIn'); await D.waitForTimeout(800);
    if(await D.isVisible('#rfLoginToggle')) throw new Error('drivers offered self sign-up (would create a login outside any fleet)');
    await D.fill('#rfLoginEmail', 'musa@lagoshaulage.com'); await D.fill('#rfLoginPw', drvPw); await D.click('#rfLoginGo'); await D.waitForTimeout(3000);
    const me = await D.evaluate(() => JSON.parse(localStorage.getItem('rf3_me') || 'null')); if(!me || me.role !== 'technician' || !me.active) throw new Error(JSON.stringify(me));
    const plates = await D.evaluate(() => RF.Store.list('truck').map(t => t.plate)); if(!plates.includes('KJA 777 AA')) throw new Error('driver does not see the vehicle: ' + plates);
    await D.evaluate(() => window.showTab('team')); await D.waitForTimeout(800); const dt = await D.textContent('#view-team');
    if(!/Driver time clock/.test(dt) || /Users & roles|Driver hours report|Create user/.test(dt)) throw new Error('driver Team tab: ' + dt.slice(0, 200));
    await ctx2.close();
  });
  await step('the same code cannot create a second fleet', async () => {
    const r = await fcHttp('/auth/v1/signup', {email:'evil@x.com', password:'evil123', data:{name:'Evil', fleet_code:code, fleet_name:'Fake'}});
    const me = await fcHttp('/rest/v1/rpc/fc_me', {}, r.access_token); if(me) throw new Error('second account joined the fleet: ' + JSON.stringify(me));
  });
  await step('Robotik Fix sees the fleet in use', async () => {
    await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(1500); const t = await R.textContent('#fcPanel');
    if(!t.includes('in use') || !/2 user\(s\)/.test(t)) throw new Error(t.slice(0, 400));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  fcProc.kill(); await browser.close(); process.exit(errors.length ? 1 : 0);
})();
