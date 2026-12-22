// v11.2 CUSTOMER PORTAL SECURITY in the browser: email code (same answer for strangers, wrong code refused, right code
// opens the page), sign out ends the session, a broken or made-up link is refused, nothing is remembered on the device.
const { chromium } = require('playwright'); const mock = require('./mock-supabase.js');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const BASE = process.env.RF_BASE || 'http://localhost:8080/', HQ = 'https://api-hq.robotikfix.com', errors = [];
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const t = new Date().toLocaleDateString('en-CA'), rec = (id, kind, data) => mock.records.set(id, {id, kind, deleted:false, rev:1, updated_at:mock.ts(), data});
  rec('jcE', 'doc', {type:'JOB CARD', docNo:'JC-E', date:t, custName:'Mrs Funke Adeyemi', vehReg:'LSR 110 AA', jcComplaint:'Brake noise'});
  rec('cuE', 'customer', {name:'Mrs Funke Adeyemi', email:'funke@example.com'});
  const P = await ctx.newPage(); P.on('pageerror', e => errors.push('pageerror: ' + e.message)); P.on('dialog', d => d.accept());
  const c = async s => { await P.click(s); await P.waitForTimeout(500); };
  await P.goto(BASE + 'track.html'); await P.waitForTimeout(600);
  await step('a stranger\'s email gets the same answer and no code is made', async () => {
    await P.click('summary'); await P.fill('#reg', 'LSR 110 AA'); await P.fill('#email', 'stranger@example.com'); await c('#mailGo');
    if(!/If these details match/.test(await P.textContent('#app'))) throw new Error(await P.textContent('#app')); if(mock.portal.code) throw new Error('code made');
  });
  await step('the customer\'s own email: a code; a wrong code is refused', async () => {
    await c('#restart'); await P.fill('#reg', 'lsr-110-aa'); await P.fill('#email', 'Funke@Example.com'); await c('#mailGo');
    if(!mock.portal.code) throw new Error('no code'); await P.fill('#code', '000000'); await c('#codeGo');
    if(!/not right/.test(await P.textContent('#app'))) throw new Error('wrong code accepted');
  });
  await step('the right code opens the car\'s page; nothing about the customer is kept on the device', async () => {
    await P.fill('#code', mock.portal.code.code); await c('#codeGo'); await P.waitForTimeout(600);
    const b = (await P.textContent('#app')).replace(/\s+/g, ' '); if(!/JC-E/.test(b) || !/Brake noise/.test(b)) throw new Error(b.slice(0, 300));
    const ls = await P.evaluate(() => Object.keys(localStorage).filter(k => /trk/.test(k))); if(ls.length) throw new Error('kept: ' + ls);
  });
  await step('sign out ends the session (the page cannot be reopened with it)', async () => {
    const s = await P.evaluate(() => sessionStorage.getItem('rf_trk_s')); await c('#other');
    if(await P.evaluate(() => sessionStorage.getItem('rf_trk_s'))) throw new Error('session kept');
    const r = await (await fetch('http://localhost:54321/rest/v1/rpc/rf_portal_view', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({p_session:s})})).json();
    if(!r.expired) throw new Error(JSON.stringify(r));
  });
  await step('a made-up link is refused', async () => {
    await P.goto('about:blank'); await P.goto(BASE + 'track.html#t=madeup_madeup_madeup_madeup_madeup'); await P.waitForTimeout(800);
    if(!/not valid/.test(await P.textContent('#app'))) throw new Error(await P.textContent('#app'));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(0);
})();
