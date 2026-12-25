// v5.7 customer tracking page: staff post text/photo/video updates, share quotation; 11.2: the customer opens a private,
// expiring, cancellable link (plate + name no longer opens anything).
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://api-hq.robotikfix.com';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const route = async ctx => ctx.route(HQ + '/**', async rt => { const r = rt.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postDataBuffer()}); }catch(e){ return rt.abort('connectionreset'); }
    await rt.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','1'); sessionStorage.setItem('rf_start','doc'); }); await route(ctx);
  const A = await ctx.newPage(); A.on('pageerror', e => errors.push('A ' + e.message)); A.on('dialog', d => d.accept());
  await A.goto('http://localhost:8080/index.html'); await A.waitForTimeout(800);
  await step('staff connects to the team database', async () => {
    await c(A, '#tabSyncBtn'); await A.fill('#rfCfgUrl', HQ); await A.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(A, '#rfConnectTeam'); await A.waitForTimeout(500);
    await c(A, '#rfLoginToggle'); await A.fill('#rfLoginName', 'Abiodun'); await A.fill('#rfLoginEmail', 'boss@rf.com'); await A.fill('#rfLoginPw', 'secret123'); await c(A, '#rfLoginGo'); await A.waitForTimeout(1000);
    await A.evaluate(() => { RF.Cloud.stopPolling(); window.askConfirm = () => Promise.resolve(true); });
  });
  const t0 = new Date().toISOString().slice(0, 10), eta = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  await A.evaluate(([d, e]) => {
    RF.Store.put('doc', {id:'jc1', type:'JOB CARD', docNo:'JC-2026-050', date:d, status:'Approved', custName:'Maersk Nigeria Limited', custPhone:'08033078402', vehReg:'AKD 602 JE', vehMakeModel:'Mitsubishi Pajero Sport', jcComplaint:'Brake noise when stopping', companyIdx:1, companyName:'ROBOTIK FIX AUTOMOBILE SERVICES LIMITED', parts:[], labour:[], grand:0, savedAt:d + 'T08:00:00Z'});
    RF.Store.put('doc', {id:'q1', type:'QUOTATION', docNo:'QT-2026-020', date:d, status:'Sent', custName:'Maersk Nigeria Limited', vehReg:'AKD 602 JE', companyIdx:1, parts:[{qty:2, desc:'Front brake discs', price:45000}], labour:[{qty:1, desc:'Fit discs and pads', price:20000}], grand:110000, savedAt:d + 'T09:00:00Z'});
    RF.Store.put('joblink', {id:'jl1', from:'jc1', to:'q1'});
    RF.Store.put('jobtrack', {id:'jt_jc1', rootId:'jc1', stage:'In progress', promised:e, history:[]});
  }, [t0, eta]);
  await A.evaluate(() => RF.Cloud.flush()); await A.waitForTimeout(300);
  await step('job card shows CUSTOMER UPDATES panel with link', async () => {
    await A.evaluate(() => loadDoc('jc1')); await A.waitForTimeout(800);
    const t = await A.textContent('#rfCustUpd'); if(!t.includes('CUSTOMER UPDATES') || !t.includes('In progress') || !t.includes('private to this customer') || !t.includes('QT-2026-020')) throw new Error(t.slice(0, 500));
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64'), ok = (v, m) => { if(!v) throw new Error(m); };
  const upd = '#rfCustUpd', media = p => p.$$eval('#rfCustUpd img, #rfCustUpd video, #rfCustUpd a[href*="rf-media"]', a => a.map(e => [e.tagName, e.getAttribute('src') || e.getAttribute('href'), e.naturalWidth || 0]));
  await step('photos open for everyone with the address before the lock (the state we are closing)', async () => {
    await A.setInputFiles('#cuFiles', [{name:'disc.png', mimeType:'image/png', buffer:png}, {name:'noise.mp4', mimeType:'video/mp4', buffer:Buffer.alloc(2048, 1)}]); await A.fill('#cuText', 'Discs measured'); await c(A, '#cuPost'); await A.waitForTimeout(1500); await A.evaluate(() => RF.Cloud.flush());
    const u = await A.evaluate(() => RF.Store.list('jobupdate')[0]); ok(u && u.media.length === 2, 'not stored'); const r = await fetch('http://localhost:54321/storage/v1/object/public/rf-media/' + u.media[0].path); ok(r.status === 200, 'open ' + r.status); });
  mock.lock.on = true;
  await step('after the lock the plain address is refused', async () => { const k = [...mock.media.keys()][0]; ok((await fetch('http://localhost:54321/storage/v1/object/public/rf-media/' + k)).status === 400, 'still open'); ok((await fetch('http://localhost:54321/storage/v1/object/sign/rf-media/' + k + '?token=guess')).status === 400, 'guessed'); ok((await fetch('http://localhost:54321/storage/v1/object/sign/rf-media/' + k, {method:'POST', body:'{}'})).status === 400, 'signed without a sign-in'); });
  await step('workshop staff still see the photo, the video and the full-size link', async () => {
    await A.evaluate(() => { loadDoc('jc1'); }); await A.waitForTimeout(1500); const m = await media(A); ok(m.length === 3, 'items ' + m.length); ok(m.every(x => /\/object\/sign\/rf-media\/.+\?token=/.test(x[1])), JSON.stringify(m)); ok(m.find(x => x[0] === 'IMG')[2] === 2, 'picture did not load'); });
  await step('a private link is never saved in a record', async () => { const s = await A.evaluate(() => JSON.stringify(RF.Store.list('jobupdate'))); ok(/object\/public\/rf-media/.test(s) && !/object\/sign|token=/.test(s), s.slice(0, 200)); ok(![...mock.records.values()].some(r => /object\/sign/.test(JSON.stringify(r.data))), 'in the database'); });
  await step('a printed or shared document carries links that open', async () => { const h = await A.evaluate(async () => { const m = RF.Store.list('jobupdate')[0].media[0]; return await RF.signHtml('<img src="' + m.url + '"><img src="' + m.url + '">'); }); ok((h.match(/object\/sign/g) || []).length === 2 && !/object\/public/.test(h), h); });
  await step('one request per file, however often it is shown', async () => { const n = mock.lock.asked; await A.evaluate(() => { loadDoc('jc1'); }); await A.waitForTimeout(800); await A.evaluate(() => { loadDoc('jc1'); }); await A.waitForTimeout(800); ok(mock.lock.asked === n, 'asked again ' + (mock.lock.asked - n)); });
  await step('the customer sees the photos through the private tracking link, and nothing without it', async () => {
    const cx = await browser.newContext({viewport:{width:390, height:844}}); await route(cx); const C = await cx.newPage(); const L = await A.evaluate(() => RF.plMake('jc1')); await C.goto('http://localhost:8080/track.html' + L.url.slice(L.url.indexOf('#'))); await C.waitForTimeout(1500);
    const i = await C.$eval('.media img', e => [e.naturalWidth, e.src]); ok(i[0] === 2 && /object\/sign/.test(i[1]), 'customer picture ' + i); ok(/object\/sign/.test(await C.$eval('.media video', e => e.src)), 'customer video'); ok(await C.$('.media a[href*="object/sign"]'), 'customer link'); await cx.close();
    const n = await browser.newContext(); await route(n); const N = await n.newPage(); await N.goto('http://localhost:8080/track.html'); await N.waitForTimeout(500); ok(!(await N.$('.media')), 'shown without a link'); await n.close(); });
  await step('a person who signed up but is not approved cannot open a photo', async () => { const e = 'out@x.com'; await fetch('http://localhost:54321/auth/v1/signup', {method:'POST', body:JSON.stringify({email:e, password:'secret123', data:{name:'Out'}})}); const j = await (await fetch('http://localhost:54321/auth/v1/token?grant_type=password', {method:'POST', body:JSON.stringify({email:e, password:'secret123'})})).json();
    ok(j.access_token, 'no account'); const k = [...mock.media.keys()][0]; const r = await fetch('http://localhost:54321/storage/v1/object/sign/rf-media/' + k, {method:'POST', headers:{Authorization:'Bearer ' + j.access_token}, body:'{}'}); ok(r.status === 400, 'signed ' + r.status); });
  await step('Partners screen drawn again while its lists are loading: no error', async () => { const seen = []; A.on('console', m => { if(m.type() === 'error' && /onclick|innerHTML/.test(m.text())) seen.push(m.text()); });
    let hold = true; await A.route('**/rf_adverts*', async r => { if(hold){ hold = false; await new Promise(z => setTimeout(z, 900)); } await r.fallback(); });
    await A.evaluate(() => { window.showTab('partners'); }); await A.waitForTimeout(500); await A.evaluate(() => { document.getElementById('view-partners').innerHTML = ''; }); await A.waitForTimeout(1400); ok(!seen.length, seen[0]); });
  await step('a company\'s own database with open photos keeps working', async () => { mock.lock.on = false; mock.lock.noSign = true; await A.reload(); await A.waitForTimeout(1800); await A.evaluate(() => { loadDoc('jc1'); }); await A.waitForTimeout(1500); const m = await media(A); ok(m.find(x => x[0] === 'IMG')[2] === 2 && m.every(x => /object\/public/.test(x[1])), JSON.stringify(m)); const n = mock.lock.asked; await A.waitForTimeout(2500); ok(mock.lock.asked - n < 4, 'asks again and again: ' + (mock.lock.asked - n)); mock.lock.on = true; mock.lock.noSign = false; });
  await step('server files: signed-in people by role, customers by link, tested before the lock, undo', async () => { const fs = require('fs'), d = __dirname + '/../deploy/server/', q = fs.readFileSync(d + 'security-2.sql', 'utf8'), s = fs.readFileSync(d + 'security-update-2.sh', 'utf8');
    ok(!/using \(true\)/.test(q) && /s\.active is true/.test(q) && /rf_my_fleet/.test(q), 'rules'); ok(s.indexOf('robotik-backup ||') < s.indexOf('set public = false') && s.indexOf("private link did not open") < s.indexOf('set public = false') && /undo/.test(s), 'order'); });
  await browser.close(); mock.srv.close(); console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
