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
  await step('share quotation with the customer', async () => { await A.check('#cuQuote'); await A.waitForTimeout(300); const v = await A.evaluate(() => RF.Store.get('jobtrack', 'jt_jc1').portalQuote); if(v !== 'q1') throw new Error(v); });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');
  await step('post an update with a photo and a video', async () => {
    await A.fill('#cuText', 'Front discs measured 22.1 mm, below the limit. New discs ordered.');
    await A.setInputFiles('#cuFiles', [{name:'disc.png', mimeType:'image/png', buffer:png}, {name:'noise.mp4', mimeType:'video/mp4', buffer:Buffer.alloc(2048, 1)}]);
    await A.waitForTimeout(200); if(!/1 photo and 1 video/.test(await A.textContent('#cuPicked'))) throw new Error('picked');
    await c(A, '#cuPost'); await A.waitForTimeout(1500);
    const u = await A.evaluate(() => RF.Store.list('jobupdate')); if(u.length !== 1 || u[0].media.length !== 2 || u[0].media[0].type !== 'image' || u[0].media[1].type !== 'video' || !u[0].media[0].url.startsWith('https://api-hq.robotikfix.com/storage/v1/object/public/rf-media/jobs/jc1/')) throw new Error(JSON.stringify(u).slice(0, 400));
    if(mock.media.size !== 2) throw new Error('stored ' + mock.media.size);
  });
  await A.evaluate(() => RF.Cloud.flush()); await A.waitForTimeout(400);
  const C = await (await (async () => { const cx = await browser.newContext({viewport:{width:390, height:844}}); await route(cx); return cx; })()).newPage();
  C.on('pageerror', e => errors.push('C ' + e.message)); C.on('console', m => { if(m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('C console ' + m.text()); });
  let link = '';
  await step('11.2: plate + name no longer opens a job; staff make a private link (secret after #, 30 days)', async () => {
    await C.goto('http://localhost:8080/track.html?reg=AKD602JE'); await C.waitForTimeout(500);
    if(await C.$('#name')) throw new Error('the old plate + name form is still there');
    if(!/private link/.test(await C.textContent('#app'))) throw new Error('no explanation');
    const L = await A.evaluate(() => RF.plMake('jc1')); link = L.url;
    if(!/\/track\.html#t=[A-Za-z0-9_-]{30,}$/.test(link)) throw new Error(link);
    if(new Date(L.expires) < new Date(Date.now() + 29 * 864e5)) throw new Error('expiry ' + L.expires);
    const h = mock.portal.links[mock.portal.links.length - 1]; if(link.includes(h.hash)) throw new Error('hash in link');
  });
  await step('customer sees stage, completion date, update, photo, video and quotation', async () => {
    await C.goto('http://localhost:8080/track.html' + link.slice(link.indexOf('#'))); await C.waitForTimeout(1500);
    if(/#t=/.test(C.url())) throw new Error('the secret stays in the address bar');
    const t = (await C.textContent('#app')).replace(/\s+/g, ' ');
    if(!t.includes('Repair in progress') || !t.includes('Expected completion') || !t.includes('Front discs measured 22.1 mm') || !t.includes('QT-2026-020') || !/Total\s*₦110,000\.00/.test(t) || !t.includes('Brake noise when stopping')) throw new Error(t.slice(0, 900));
    const img = await C.$eval('.media img', i => [i.naturalWidth, i.src]); if(!img[0]) throw new Error('image not loaded ' + img[1]);
    if(!(await C.$('.media video'))) throw new Error('no video');
    if(!(await C.isVisible('text=Call us'))) throw new Error('no contact');
    await C.screenshot({path:'/tmp/portal.png', fullPage:true});
  });
  await step('customer can approve the quotation from the page', async () => {
    mock.approvals.set('tok_abcdefghijklmnopqrstuvwx', {token:'tok_abcdefghijklmnopqrstuvwx', doc_id:'q1', doc_no:'QT-2026-020', status:'pending', data:{}});
    await c(C, '#refresh'); await C.waitForTimeout(800); const href = await C.getAttribute('a[href^="approve.html"]', 'href'); if(href !== 'approve.html?t=tok_abcdefghijklmnopqrstuvwx') throw new Error(href);
  });
  await step('removing an update hides it and deletes the files', async () => {
    await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); }); await c(A, '[data-cudel]'); await A.waitForTimeout(500); await A.evaluate(() => RF.Cloud.flush()); await A.waitForTimeout(300);
    if(mock.media.size !== 0) throw new Error('files left ' + mock.media.size);
    await c(C, '#refresh'); await C.waitForTimeout(800); const t = await C.textContent('#app'); if(t.includes('Front discs measured')) throw new Error('still visible');
  });
  await step('cancelling the link in the job ends the customer\'s page at once', async () => {
    await A.evaluate(() => { loadDoc('jc1'); }); await A.waitForTimeout(1200);
    await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
    await c(A, '[data-plx]'); await A.waitForTimeout(600);
    await c(C, '#refresh'); await C.waitForTimeout(800); const t = await C.textContent('#app'); if(!/session has ended/.test(t)) throw new Error(t.slice(0, 200));
    await C.goto('about:blank'); await C.goto('http://localhost:8080/track.html' + link.slice(link.indexOf('#'))); await C.waitForTimeout(900);
    if(!/cancelled/.test(await C.textContent('#app'))) throw new Error('cancelled link still opens');
  });
  if(errors.length) console.log(errors.length + ' FAILED', errors); else console.log('NO ERRORS');
  await browser.close(); mock.srv.close();
})();
