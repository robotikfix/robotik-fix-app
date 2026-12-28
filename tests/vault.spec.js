// 11.12: secrets kept on a device are locked, and links from outside cannot quietly change things
const { chromium } = require('playwright'); const fs = require('fs'), B = 'http://localhost:8080/';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']}), errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  const mk = async () => { const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_co_partner', '0'); sessionStorage.setItem('rf_co_fleet', '0'); }); const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); return [ctx, p]; };
  const store = p => p.evaluate(() => JSON.stringify(localStorage)), ok = (v, m) => { if(!v) throw new Error(m); };
  const keys = async p => { await p.evaluate(() => showTab('plans')); await p.waitForTimeout(300); await p.click('[data-seg="plans"][data-k="offline"]'); await p.waitForTimeout(300); };
  const say = p => p.evaluate(() => { window.__t = []; const o = window.toast; window.toast = (m, b) => { window.__t.push(String(m)); return o && o(m, b); }; });
  const [ctx, P] = await mk(); let d = '', file = '';

  await step('old plain secrets are locked by themselves, none is lost', async () => {
    await P.goto(B + 'index.html'); await P.waitForTimeout(700);
    d = await P.evaluate(async () => { const k = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify']), j = await crypto.subtle.exportKey('jwk', k.privateKey);
      localStorage.setItem('rf3_licence_priv', JSON.stringify(j)); localStorage.setItem('rf3_partner_cloud_reg', 'RFC-0123456789ABCDEF01234567'); localStorage.setItem('robotik_admin_pin_v1', '482913'); return j.d; });
    await P.reload(); await P.waitForTimeout(1500); const s = await store(P);
    ok(!s.includes(d) && !s.includes('RFC-0123') && !s.includes('482913'), 'still readable'); ok(/rf3_licence_priv":"v1\./.test(s) && /rf3_partner_cloud_reg":"v1\./.test(s) && /robotik_admin_pin_v1":"h1\./.test(s), 'not locked: ' + s.slice(0, 200));
  });
  await step('the lock itself cannot be copied out', async () => { const r = await P.evaluate(() => new Promise(ok => { const o = indexedDB.open('robotik_vault', 1); o.onsuccess = () => { const q = o.result.transaction('k').objectStore('k').get('main'); q.onsuccess = async () => { try{ await crypto.subtle.exportKey('raw', q.result); ok('exported'); }catch(e){ ok(q.result.extractable === false ? 'refused' : 'extractable'); } }; }; })); ok(r === 'refused', r); });
  await step('the Admin PIN still opens with the right PIN only', async () => {
    const t = async pin => { const w = P.evaluate(() => checkAdminPin('test')); await P.waitForTimeout(150); await P.fill('#confirmPinInput', pin); await P.click('#confirmOk'); return w; };
    ok(await t('482913') === true, 'right PIN refused'); ok(await t('482914') === false, 'wrong PIN accepted'); ok(await t(await P.evaluate(() => localStorage.getItem('robotik_admin_pin_v1'))) === false, 'fingerprint accepted as PIN');
  });
  await step('the signing key works after a restart and is ready to sign', async () => {
    await P.reload(); await P.waitForTimeout(1200); await keys(P); ok(await P.$('#hqIssue') && await P.$('#hqExp'), 'key not found after restart');
  });
  await step('export needs a password, and the file does not show the key', async () => {
    await P.click('#hqExp'); await P.waitForTimeout(200); await P.fill('#rfF_0', 'short'); await P.fill('#rfF_1', 'short'); await P.click('#rfMs'); await P.waitForTimeout(300); ok(await P.$('#rfF_0'), 'short password accepted');
    await P.fill('#rfF_0', 'garage-lagos-2026'); await P.fill('#rfF_1', 'garage-lagos-2026'); const [dl] = await Promise.all([P.waitForEvent('download'), P.click('#rfMs')]); file = await dl.path(); const x = fs.readFileSync(file, 'utf8'); ok(JSON.parse(x).format === 'rfkey-1' && !x.includes(d), 'key readable in file');
  });
  const imp = async (p, f, pass) => { await keys(p); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#hqImp')]); await fc.setFiles({name:'k.json', mimeType:'application/json', buffer:f}); await p.waitForTimeout(400); if(pass){ await p.fill('#rfF_0', pass); await p.click('#rfMs'); await p.waitForTimeout(1500); } };
  await step('another device: wrong password refused, right one works', async () => { const [c2, Q] = await mk(); await Q.goto(B + 'index.html'); await Q.waitForTimeout(700); const f = fs.readFileSync(file);
    await imp(Q, f, 'wrong-password'); ok(!(await store(Q)).includes('rf3_licence_priv'), 'wrong password accepted'); await Q.click('#rfMc');
    await imp(Q, f, 'garage-lagos-2026'); const s = await store(Q); ok(/rf3_licence_priv":"v1\./.test(s) && !s.includes(d), 'not imported'); await keys(Q); ok(await Q.$('#hqIssue'), 'no key'); await c2.close(); });
  await step('an old export file (before 11.12) can still be imported', async () => { const [c2, Q] = await mk(); await Q.goto(B + 'index.html'); await Q.waitForTimeout(700);
    const j = await Q.evaluate(async () => { const k = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify']); return crypto.subtle.exportKey('jwk', k.privateKey); });
    await imp(Q, Buffer.from(JSON.stringify({robotikLicenceKey:j}))); await Q.waitForTimeout(500); const s = await store(Q); ok(/rf3_licence_priv":"v1\./.test(s) && !s.includes(j.d), 'old file'); await c2.close(); });
  for(const app of ['partner', 'fleet']) await step(app + ': a link cannot quietly swap the code', async () => { const [c2, Q] = await mk(), code = () => Q.evaluate(() => localStorage.getItem('rf3_partner_code'));
    await Q.goto(B + app + '/index.html?k=GAR-AAAA1111'); await Q.waitForTimeout(900); ok(await code() === 'GAR-AAAA1111', 'first code not kept: ' + await code());
    await Q.goto(B + app + '/index.html?k=GAR-EVIL9999'); await Q.waitForTimeout(2600); ok(await code() === 'GAR-AAAA1111', 'swapped without asking'); ok((await Q.textContent('#confirmMsg')).includes('GAR-EVIL9999'), 'did not ask'); ok(!Q.url().includes('k='), 'code left in address');
    await Q.click('#confirmCancel', {force:true}); await Q.waitForTimeout(300); ok(await code() === 'GAR-AAAA1111', 'swapped after No'); await c2.close(); });
  await step('a quotation carried inside a link says it was not checked', async () => { const [c2, Q] = await mk(); const b = Buffer.from(JSON.stringify({biz:'Fake Garage', docType:'Quotation', docNo:'1', grand:900000, wa:'2348000000000', labour:[{desc:'<img src=x onerror=window.__x=1>', qty:1, price:900000}]})).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
    await Q.goto(B + 'approve.html#d=' + b); await Q.waitForTimeout(600); ok((await Q.textContent('#src')).includes('not checked'), 'no notice'); ok(!(await Q.evaluate(() => window.__x)), 'script ran'); await c2.close(); });
  await step('pages fed by someone else’s database say so; other addresses are refused', async () => { const [c2, Q] = await mk(), EV = 'https://evilgarage123.supabase.co'; let hit = 0; await c2.route(u => /evil/.test(u.hostname), r => { hit++; const u = r.request().url(); r.fulfill({status:200, headers:{'access-control-allow-origin':'*', 'access-control-allow-headers':'*'}, contentType:'application/json', body:JSON.stringify(/ship/.test(u) ? {no:'S1', status:'transit', company:'Robotik Fix', stops:[]} : {status:'pending', data:{biz:'Robotik Fix', grand:5}})}); });
    const k = 'sb_publishable_0123456789abcdef', tk = 'abcdefghijklmnopqrstuvwx';
    await Q.goto(B + 'garage/approve.html?p=evilgarage123&k=' + k + '&t=' + tk); await Q.waitForTimeout(700); ok((await Q.textContent('#src')).includes('independent garage'), 'approve');
    await Q.goto(B + 'garage/track.html?p=evilgarage123&k=' + k + '&n=Robotik'); await Q.waitForTimeout(500); ok((await Q.textContent('#src')).includes('independent garage'), 'track');
    await Q.goto(B + 'shipment.html?t=' + tk + '&u=' + encodeURIComponent(EV) + '&k=' + k); await Q.waitForTimeout(700); ok((await Q.textContent('#src')).includes('has not checked'), 'shipment');
    hit = 0; for(const u of ['https://evil.com', 'https://evil.com/robotikfix.com', 'https://robotikfix.com.evil.com', 'https://evilrobotikfix.com']){ await Q.goto(B + 'shipment.html?t=' + tk + '&u=' + encodeURIComponent(u) + '&k=' + k); await Q.waitForTimeout(250); ok((await Q.textContent('#box')).includes('incomplete'), u); } ok(hit === 0, 'contacted ' + hit); await c2.close(); });
  for(const app of ['partner', 'fleet', 'sme']) await step(app + ': a late answer from the server does not wipe what is being typed in Setup', async () => { const [c2, Q] = await mk(); let go; const w = new Promise(k => go = k);
    await c2.route(u => /^api-/.test(u.hostname), async r => { const pub = /rf_public/.test(r.request().url()); if(pub) await w; await r.fulfill({status:200, headers:{'access-control-allow-origin':'*', 'access-control-allow-headers':'*'}, contentType:'application/json', body:pub ? JSON.stringify([{value:{url:'https://api-hq.robotikfix.com', key:'sb_publishable_0123456789abcdef'}}]) : '[]'}).catch(() => {}); });
    await Q.goto(B + app + '/index.html'); await Q.waitForTimeout(1500); await Q.evaluate(() => showTab('sync')); await Q.waitForTimeout(400);
    const ids = await Q.$$eval('#view-sync input', e => e.filter(x => x.id && x.offsetParent && /text|email|password|tel/.test(x.type)).map(x => x.id)); ok(ids.length > 2, 'no boxes');
    for(const i of ids) await Q.fill('#' + i, 'typed-' + i); const last = ids[ids.length - 1]; await Q.evaluate(() => { document.querySelector('#rfSetupCards').firstElementChild.dataset.old = 1; }); go(); await Q.waitForTimeout(1200);
    ok(!(await Q.$('[data-old]')), 'screen was not drawn again, nothing tested'); const lost = await Q.evaluate(l => l.filter(i => (document.getElementById(i) || {}).value !== 'typed-' + i), ids); ok(!lost.length, 'lost: ' + lost.join()); ok(await Q.evaluate(() => document.activeElement.id) === last, 'cursor lost'); await c2.close(); });
  await browser.close(); console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
