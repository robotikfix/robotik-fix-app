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
  const d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  await F.evaluate(([d1, d2]) => { const S = RF.Store, v = S.list('truck')[0]; S.put('truck', Object.assign({}, v, {dept:'Logistics'}));
    S.put('ffuel', {vehicleId:v.id, date:d1, litres:50, cost:45000, receiptNo:'R-1', station:'Total Lekki'});
    S.put('fservice', {vehicleId:v.id, date:d1, type:'Brakes', vendor:'Ade Motors', cost:53750, vat:3750, ref:'AM-77'});
    S.put('fservice', {vehicleId:v.id, date:d2, type:'Repair', vendor:'Ade Motors', cost:90000, payStatus:'awaiting', ref:'AM-78'});
    S.put('fservice', {vehicleId:v.id, date:d2, type:'Service', vendor:'In-house', cost:8000});
    S.put('fcost', {vehicleId:v.id, date:d2, category:'Insurance premium', amount:120000}); }, [d(3), d(1)]);
  await step('Accounting engine switch: ERPNext shows the offer and the connection form', async () => {
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300); await hc(F, '[data-seg="freports"][data-k="acct"]'); await F.waitForTimeout(500);
    if(!(await F.$('#erpEngine'))) throw new Error('no engine card'); await hc(F, '[data-acen="erpnext"]'); await F.waitForTimeout(900);
    const t = await F.textContent('#erpEngine'); for(const x of ['No accounting software yet', 'Ask Robotik Fix', 'API key', 'Accounts Manager']) if(!t.includes(x)) throw new Error('missing ' + x + ': ' + t.slice(0, 300));
  });
  await step('connect: secret goes to the Fleet Cloud only', async () => {
    await F.fill('#erpUrl', 'http://acme.local'); await hc(F, '#erpGo'); await F.waitForTimeout(500); if(await F.$('#erpSave')) throw new Error('http accepted');
    await F.fill('#erpUrl', 'https://acme.frappe.cloud/'); await F.fill('#erpKey', 'k123'); await F.fill('#erpSec', 's456-secret'); await hc(F, '#erpGo'); await F.waitForTimeout(1500);
    const st = await fcHttp('/__fc92'); if(st.erpSecret !== 's456-secret' || st.erp.url !== 'https://acme.frappe.cloud') throw new Error(JSON.stringify(st.erp));
    const leak = await F.evaluate(() => JSON.stringify(localStorage).includes('s456-secret') || document.body.innerHTML.includes('s456-secret')); if(leak) throw new Error('secret kept on the phone');
    const t = await F.textContent('#erpBody'); if(!/Connected/.test(t) || !/fleet-api@acme.ng/.test(t) || !/Acme Logistics Ltd/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('create fleet accounts in ERPNext and map them; department → cost centre', async () => {
    await hc(F, '#erpMk'); await F.waitForTimeout(6500);
    const sel = await F.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-erpm]')].map(s => [s.dataset.erpm, s.value]))); if(sel.fuel !== 'Fuel - ALL' || sel.tyres !== 'Tyres - ALL' || sel.ins !== 'Vehicle insurance - ALL') throw new Error(JSON.stringify(sel));
    await F.selectOption('[data-erpm="credit"]', 'Cash - ALL'); await F.selectOption('[data-erpm="vat"]', 'VAT Input - ALL'); await F.selectOption('[data-erpcc="Logistics"]', 'Logistics - ALL'); await hc(F, '#erpSave'); await F.waitForTimeout(800);
    const m = (await fcHttp('/__fc92')).erp.map; if(m.credit !== 'Cash - ALL' || m.vat !== 'VAT Input - ALL' || m.cc.Logistics !== 'Logistics - ALL' || m.party !== 'on' || m.maint !== 'Vehicle repairs and maintenance - ALL') throw new Error(JSON.stringify(m));
  });
  await step('post now: right categories, VAT split, supplier, approval rule, departments', async () => {
    await hc(F, '#erpPost'); await F.waitForTimeout(1500); const st = await fcHttp('/__fc92'); const E = st.erpCalls[st.erpCalls.length - 1], by = k => E.filter(e => e.kind === k);
    const fuel = by('ffuel')[0], svc = by('fservice'), cost = by('fcost')[0];
    if(!fuel || fuel.party !== '' || fuel.lines[0].cat !== 'fuel' || fuel.lines[0].amount !== 45000 || fuel.lines[0].dept !== 'Logistics') throw new Error('fuel ' + JSON.stringify(fuel));
    const ade = svc.find(e => e.party === 'Ade Motors'); if(!ade || JSON.stringify(ade.lines.map(l => [l.cat, l.amount])) !== '[["maint",50000],["vat",3750]]' || ade.ref !== 'AM-77') throw new Error('service ' + JSON.stringify(svc));
    if(svc.some(e => e.ref === 'AM-78')) throw new Error('invoice awaiting approval was posted');
    if(!svc.some(e => e.party === '' && e.lines[0].amount === 8000)) throw new Error('in-house job should post without a supplier');
    if(!cost || cost.lines[0].cat !== 'ins') throw new Error('cost ' + JSON.stringify(cost));
    if(Object.keys(st.erpDocs).length !== 4) throw new Error('posted ' + Object.keys(st.erpDocs).length);
  });
  await step('posting again sends nothing new; a changed record is re-posted', async () => {
    await F.evaluate(() => { localStorage.removeItem('fleet:rf3_erp_auto_at'); localStorage.removeItem('rf3_erp_auto_at'); }); await hc(F, '#erpPost'); await F.waitForTimeout(1200);
    let t = await F.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' | ')); if(!/Nothing new to post/.test(t)) throw new Error(t);
    const h = await F.evaluate(() => { const x = RF.Store.list('fcost')[0]; const a = RF.erpEntries().find(e => e.src === x.id).hash; RF.Store.put('fcost', Object.assign({}, x, {amount:125000})); return [a, RF.erpEntries().find(e => e.src === x.id).hash]; });
    if(h[0] === h[1]) throw new Error('hash did not change');
    await hc(F, '#erpPost'); await F.waitForTimeout(1200); t = await F.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' | ')); if(!/1 changed/.test(t)) throw new Error(t);
  });
  await step('posted entries link to ERPNext; files engine still works', async () => {
    await hc(F, '[data-acp="month"]'); await F.waitForTimeout(1200); const href = await F.evaluate(() => (document.querySelector('#erpBody a[href*="/app/journal-entry/"]') || {}).href);
    if(!/^https:\/\/acme\.frappe\.cloud\/app\/journal-entry\/ACC-JV-2026-/.test(href || '')) throw new Error('link ' + href);
    await hc(F, '[data-acen="files"]'); await F.waitForTimeout(600); if(!(await F.$('#acQbo')) || await F.$('#erpBody')) throw new Error('files engine');
  });
  await step('Robotik Fix HQ: client ERPNext list and managed-site connection', async () => {
    await c(R, '#rfTab_fleet'); await R.waitForTimeout(300); await c(R, '[data-seg=fleet][data-k=clients]'); await R.waitForTimeout(1800);
    const t = await R.textContent('#fcErp'); if(!/Lagos Haulage Ltd/.test(t) || !/acme\.frappe\.cloud/.test(t) || /s456/.test(t)) throw new Error(t.slice(0, 300));
    await R.evaluate(() => document.querySelector('#fcErp details').open = true); await R.fill('#erpHqCode', 'ACME'); await R.fill('#erpHqUrl', 'https://acme2.frappe.cloud'); await R.fill('#erpHqKey', 'k'); await R.fill('#erpHqSec', 's'); await hc(R, '#erpHqGo'); await R.waitForTimeout(800);
    const hq = (await fcHttp('/__fc92')).erpHq; if(!hq || hq.p_code !== 'ACME' || hq.p_key !== REG) throw new Error(JSON.stringify(hq));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close(); fcProc.kill(); process.exit(errors.length ? 1 : 0);
})();
