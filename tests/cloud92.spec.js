const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const { fork, execSync } = require('child_process'); try{ execSync('pkill -f "mock-supabase.js$"'); }catch(e){}
const fcProc = fork(__dirname + '/mock-supabase.js', [], {env:Object.assign({}, process.env, {PORT:'54322', FC:'1'}), stdio:'ignore'});
const FC = 'https://fleetcloudtest.supabase.co', REG = 'RFC-0123456789ABCDEF01234567';
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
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
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret1'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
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
  const hc = (P, s) => P.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s);
  const toastTxt = P => P.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' | '));
  await step('API key: fuel card company template ticks fuel-only permissions and needs the company name', async () => {
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(1200);
    const sc = await F.evaluate(() => [...document.querySelectorAll('[data-aps]:checked')].map(i => i.dataset.aps).join(','));
    if(sc !== 'fuel:write,fuel:reverse,fuel:status,vehicles:reference') throw new Error('template ' + sc);
    await F.fill('#apN', 'DemoFuel feed'); await hc(F, '#apNew'); await F.waitForTimeout(600);
    let st = await fcHttp('/__fc92'); if(st.keys.length) throw new Error('created without a company name');
    await F.fill('#apP', 'DemoFuel'); await hc(F, '#apNew'); await F.waitForTimeout(800);
    st = await fcHttp('/__fc92'); const k = st.keys[0]; if(!k || k.provider !== 'DemoFuel' || k.scopes.some(x => x.startsWith('records:'))) throw new Error(JSON.stringify(st.keys));
    if(!/shown only once/.test(await F.textContent('#rfModal'))) throw new Error('no key modal');
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on')); await F.waitForTimeout(900);
    const t = await F.textContent('#apBox'); if(!/fuel:write/.test(t) || !/DemoFuel/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('webhooks: delivery stats, failed deliveries listed and resent, test ping', async () => {
    await F.fill('#whU', 'https://erp.example.com/hook'); await hc(F, '#whAdd'); await F.waitForTimeout(800);
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on')); await F.waitForTimeout(900);
    const t = await F.textContent('#whBox'); if(!/failed in 7 days/.test(t) || !/retried automatically/.test(t)) throw new Error(t.slice(0, 400));
    await hc(F, '[data-whl]'); await F.waitForTimeout(700); if(!/8 attempt/.test(await F.textContent('#rfModal'))) throw new Error('deliveries modal');
    await hc(F, '[data-whr]'); await F.waitForTimeout(700); const st = await fcHttp('/__fc92'); if(st.hooks[0].dead[0].status !== 'queued') throw new Error('not resent');
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on')); await hc(F, '[data-wht]'); await F.waitForTimeout(600);
    if((await fcHttp('/__fc92')).pinged !== 1) throw new Error('no ping');
  });
  await step('recovery test: run now and listed', async () => {
    if(!(await F.$('#secTestNow'))) throw new Error('no recovery test button'); await hc(F, '#secTestNow'); await F.waitForTimeout(1000);
    const t = await F.textContent('#secTests'); if(!/opened and checked/.test(t)) throw new Error(t.slice(0, 200));
    if(!/photos/.test(await F.textContent('#secSnaps'))) throw new Error('snapshots without photo count');
  });
  await step('driver PIN: saved on the server only, checked by the server, lockout shown with Unlock', async () => {
    const id = await F.evaluate(() => RF.Store.put('fdriver', {name:'Musa Ade', licExp:'2030-01-01', pin:'4321'}).id); await F.waitForTimeout(1200);
    const st = await fcHttp('/__fc92'); if(st.pins[id] !== '4321') throw new Error('PIN not on server: ' + JSON.stringify(st.pins));
    const loc = await F.evaluate(id => [RF.Store.get('fdriver', id).pin, RF.Store.list('fpin').length], id); if(loc[0] !== '•' || loc[1]) throw new Error('PIN kept on the phone: ' + loc);
    const r = await F.evaluate(async id => { const d = RF.Store.get('fdriver', id); const out = [await RF.pinCheck(d, '4321')]; for(let i = 0; i < 5; i++) out.push(await RF.pinCheck(d, '0000')); out.push(await RF.pinCheck(d, '4321')); return out; }, id);
    if(JSON.stringify(r) !== '[true,false,false,false,false,false,false]') throw new Error(JSON.stringify(r));
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(1500);
    if(!/Musa Ade/.test(await F.textContent('#secPins'))) throw new Error('lock not shown'); await hc(F, '[data-pinu]'); await F.waitForTimeout(800);
    if(!(await F.evaluate(async id => RF.pinCheck(RF.Store.get('fdriver', id), '4321'), id))) throw new Error('still locked after unlock');
  });
  await step('Robotik Fix: partner sandbox and off-site backup', async () => {
    await R.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
    await hc(R, '#rfTab_fleet'); await R.waitForTimeout(300); await hc(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(1500);
    if(!(await R.$('#fcOffsite'))) throw new Error('no off-site card');
    const [dl] = await Promise.all([R.waitForEvent('download'), hc(R, '#osDl')]); if(!/offsite/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
    await hc(R, '[data-seg=fleet][data-k=fuelconnect]'); await R.waitForTimeout(1200);
    await hc(R, '#fcSbxNew'); await R.waitForTimeout(300); await R.fill('#ptIn', 'Acme Fuel'); await hc(R, '#ptOk'); await R.waitForTimeout(1200);
    const m = await R.inputValue('#rfModal textarea'); if(!/rfk_test_/.test(m) || !/fleetcloudtest/.test(m) || !/SBX 001 AA/.test(m) || !/fuel-connect\.html/.test(m)) throw new Error(m);
    await R.evaluate(() => document.getElementById('rfModal').classList.remove('on')); await R.waitForTimeout(800);
    if(!/Sandbox — Acme Fuel/.test(await R.textContent('#fcSbx'))) throw new Error('not listed');
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); fcProc.kill(); process.exit(errors.length ? 1 : 0);
})();
