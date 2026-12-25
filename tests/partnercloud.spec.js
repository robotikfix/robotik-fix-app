const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const { fork, execSync } = require('child_process'); try{ execSync('pkill -f "mock-supabase.js$"'); }catch(e){}
const fcProc = fork(__dirname + '/mock-supabase.js', [], {env:Object.assign({}, process.env, {PORT:'54322', FC:'1'}), stdio:'ignore'});
const FC = 'https://partnercloudtest.supabase.co', REG = 'RFC-0123456789ABCDEF01234567';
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
  let code = '', techPw = '';
  await step('Robotik Fix: a partner code, then open the Partner Cloud (Partners → Invite)', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret12'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    await R.evaluate(() => window.showTab('partners')); await R.waitForTimeout(500); await c(R, '[data-seg=partners][data-k=invite]'); await R.waitForTimeout(1500);
    await R.fill('#pkG', 'Ikate Auto Clinic'); await c(R, '#pkNew'); await R.waitForTimeout(1200); code = mock.pkeys.find(k => k.garage === 'Ikate Auto Clinic').code;
    if(!(await R.isVisible('#pcPanel'))) throw new Error('no Partner Cloud panel');
    if(await R.isVisible('#fcPanel')) throw new Error('Fleet Cloud panel shown under Partners');
    await R.fill('#pcU', FC); await R.fill('#pcK', 'sb_publishable_partnercloud_0123456789ab'); await R.fill('#pcR', REG); await c(R, '#pcSave'); await R.waitForTimeout(1500);
    const pubv = mock.pub.get('partner_cloud'); if(!pubv || pubv.value.url !== FC || JSON.stringify(pubv.value).includes('RFC-')) throw new Error('not published: ' + JSON.stringify(pubv));
    if(mock.pub.get('fleet_cloud')) throw new Error('wrote the fleet cloud setting');
    const st = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:code}); if(st !== 'available') throw new Error('code not activated: ' + st + ' | ' + JSON.stringify(await R.evaluate(() => [...document.querySelectorAll('.rf-toast,.toast,#toast')].map(x => x.textContent))) + ' | panel: ' + JSON.stringify((await R.textContent('#pcPanel')).slice(0, 700)));
  });
  await step('a garage code made later is activated automatically; a fleet code is not put in the Partner Cloud', async () => {
    await c(R, '[data-seg=partners][data-k=invite]'); await R.waitForTimeout(1200); await R.fill('#pkG', 'Ajah Motors'); await c(R, '#pkNew'); await R.waitForTimeout(1500);
    const c2 = mock.pkeys.find(k => k.garage === 'Ajah Motors').code; const st = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:c2}); if(st !== 'available') throw new Error(st);
    await R.evaluate(() => RF.Cloud.rest('POST', 'rf_partner_keys', {code:'RF-FLEETONLY1', garage:'Some Fleet', kind:'fleet'}, 'return=minimal')); await R.waitForTimeout(800);
    const st2 = await fcHttp('/rest/v1/rpc/fc_code_status', {p_code:'RF-FLEETONLY1'}); if(st2 !== 'unknown') throw new Error('fleet code registered in the Partner Cloud: ' + st2);
  });
  const P = await mk('http://localhost:8080/partner/?k=' + code, 'GARAGE');
  await P.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await step('garage owner: Setup → Robotik Partner Cloud → Create my garage account', async () => {
    await P.evaluate(() => window.showTab('sync')); await P.waitForTimeout(1500);
    const card = await P.textContent('#rfFleetCloud').catch(() => ''); if(!/ROBOTIK PARTNER CLOUD/.test(card) || /fleet/i.test(card)) throw new Error('card: ' + card.slice(0, 300));
    await P.fill('#fcCo', 'Ikate Auto Clinic'); await P.fill('#fcYou', 'Kunle Ade'); await P.fill('#fcLogin', 'kunle@ikateauto.com'); await P.fill('#fcPw', 'garage123'); await P.fill('#fcPw2', 'garage123'); await P.check('#fcAgree');
    await c(P, '#fcCreate'); await P.waitForTimeout(3500);
    const me = await P.evaluate(() => JSON.parse(localStorage.getItem('rf3_me') || 'null')); if(!me || me.role !== 'admin' || !me.active) throw new Error('not admin: ' + JSON.stringify(me));
    const t = await P.textContent('#rfFleetCloud'); if(!t.includes('Connected') || !t.includes('Ikate Auto Clinic')) throw new Error(t.slice(0, 300));
  });
  await step('the garage saves a job card to the cloud; links point to the garage pages with this database and this garage', async () => {
    await P.evaluate(() => RF.Store.put('doc', {type:'JOB CARD', docNo:'JC-0001', date:new Date().toISOString().slice(0, 10), vehReg:'KJA 123 AB', custName:'Musa Bello', status:'Open'})); await P.waitForTimeout(2500);
    const rows = mock.records ? [...(mock.records.values ? mock.records.values() : mock.records)] : []; 
    const link = await P.evaluate(() => typeof portalLink === 'function' ? portalLink('KJA 123 AB') : (window.RF && RF.portalLink ? RF.portalLink('KJA 123 AB') : null));
    if(link && (!/garage\/track\.html\?reg=KJA123AB&p=partnercloudtest&k=sb_publishable_/.test(link) || !/&g=[\w-]+/.test(link))) throw new Error('portal link: ' + link);
    const ab = await P.evaluate(() => typeof approveBase === 'function' ? approveBase() + approveExtra() : null); if(ab && (!/garage\/approve\.html/.test(ab) || !/p=partnercloudtest/.test(ab))) throw new Error('approve link: ' + ab);
  });
  await step('11.9: a partner garage on the Partner Cloud sees its stored photos through private links', async () => {
    await P.evaluate(FC => { const i = document.createElement('img'); i.id = 'tPriv'; i.src = FC + '/storage/v1/object/public/rf-media/f-1/jobs/x/a.jpg'; document.body.appendChild(i); }, FC); await P.waitForTimeout(1200);
    const s = await P.getAttribute('#tPriv', 'src'); await P.evaluate(() => document.getElementById('tPriv').remove()); if(!/object\/sign\/rf-media\/f-1\/jobs\/x\/a\.jpg\?token=/.test(s)) throw new Error(s); });
  await step('garage tracking page: shows the garage name, refuses an incomplete link', async () => {
    const G = await mk('http://localhost:8080/garage/track.html?reg=KJA123AB&p=partnercloudtest&k=sb_publishable_partnercloud_0123456789ab&g=11111111-2222-3333-4444-555555555555&n=Ikate%20Auto%20Clinic&t=2348031234567', 'TRACK');
    const h = await G.textContent('.brand b'); if(h !== 'IKATE AUTO CLINIC') throw new Error('header: ' + h);
    const G2 = await mk('http://localhost:8080/garage/track.html?reg=KJA123AB', 'TRACK2'); if(!/incomplete/.test(await G2.textContent('#app'))) throw new Error('no incomplete message');
    await G.close(); await G2.close();
  });
  await step('garage admin creates a technician login; it says Robotik Partner Cloud', async () => {
    await P.evaluate(() => window.showTab('team')); await P.waitForTimeout(600); await c(P, '[data-seg=team][data-k=users]'); await P.waitForTimeout(1500);
    await c(P, '#rfNewUser'); await P.waitForTimeout(300);
    await P.fill('#rfF_0', 'Tayo Tech'); await P.fill('#rfF_1', 'tayo@ikateauto.com'); techPw = await P.inputValue('#rfF_2');
    const opt = await P.$$eval('#rfF_3 option', o => o.map(x => [x.value, x.textContent])); const tech = opt.find(o => /technician/i.test(o[1])) || opt[opt.length - 1]; await P.selectOption('#rfF_3', tech[0]);
    await c(P, '#rfMs'); await P.waitForTimeout(2500);
    const box = await P.textContent('#rfModal'); if(!/can now sign in/.test(box) || !/Robotik Partner Cloud/.test(box)) throw new Error(box.slice(0, 300));
  });
  await step('technician on another phone signs in and sees the garage job card', async () => {
    const ctx2 = await browser.newContext({viewport:{width:390, height:844}});
    for(const [base, port] of [[HQ, 54321], [FC, 54322]]) await ctx2.route(base + '/**', async route => { const r = route.request(); const u = r.url().replace(base, 'http://localhost:' + port);
      const resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
    const T = await ctx2.newPage(); T.on('pageerror', e => errors.push('TECH pageerror: ' + e.message));
    await T.goto('http://localhost:8080/partner/'); await T.waitForTimeout(1500); await T.evaluate(() => window.showTab('sync')); await T.waitForTimeout(1200);
    await T.click('[data-fcm=signin]'); await T.waitForTimeout(500); await T.click('#fcSignIn'); await T.waitForTimeout(800);
    if(await T.isVisible('#rfLoginToggle')) throw new Error('staff offered self sign-up');
    await T.fill('#rfLoginEmail', 'tayo@ikateauto.com'); await T.fill('#rfLoginPw', techPw); await T.click('#rfLoginGo'); await T.waitForTimeout(3500);
    const me = await T.evaluate(() => JSON.parse(localStorage.getItem('rf3_me') || 'null')); if(!me || me.role !== 'technician' || !me.active) throw new Error(JSON.stringify(me));
    const docs = await T.evaluate(() => RF.Store.list('doc').map(d => d.docNo)); if(!docs.includes('JC-0001')) throw new Error('job card not synced: ' + docs);
  });
  await step('the Fleet Cloud panel in the Fleet tab is unaffected', async () => {
    await R.evaluate(() => window.showTab('fleet')); await R.waitForTimeout(400); await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(1200);
    if(!(await R.isVisible('#fcPanel'))) throw new Error('no fleet panel'); if(await R.inputValue('#fcU')) throw new Error('fleet panel shows the partner cloud address');
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  try{ fcProc.kill(); }catch(e){} await browser.close(); process.exit(errors.length ? 1 : 0);
})();
