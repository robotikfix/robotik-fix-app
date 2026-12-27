// v11.9.1: automatic sign-out counts time with the app closed; signing out cancels the sign-in on the server, also with an expired pass
const { chromium } = require('playwright'); require('./mock-supabase.js');
const ROOT = 'http://localhost:8080/', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']}); const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  const post = async (p, o) => (await fetch(DB + p, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(o)})).json();
  await post('/auth/v1/signup', {email:'boss@x.com', password:'secret123', data:{name:'Boss'}});
  const S = await post('/auth/v1/token?grant_type=password', {email:'boss@x.com', password:'secret123'});
  // one phone: signed in, limit in hours, minutes since last use, pass expired or not, internet or not
  const phone = async (o) => {
    const ctx = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block'}); const calls = []; ctx.calls = calls; ctx.offlineAuth = false;
    await ctx.route(u => u.href.startsWith(DB + '/auth/v1/'), async r => {
      const u = new URL(r.request().url()), h = {'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'*'};
      if(r.request().method() === 'OPTIONS') return r.fulfill({status:200, headers:h});
      if(ctx.offlineAuth) return r.abort();
      const bearer = (r.request().headers().authorization || '').replace('Bearer ', '');
      if(u.pathname.endsWith('/logout')){ const dead = bearer === 'expired'; calls.push('logout ' + u.searchParams.get('scope') + (dead ? ' refused' : ' ok')); return r.fulfill({status:dead ? 403 : 204, headers:h}); }
      if(u.search.includes('refresh_token')){ calls.push('refresh'); return r.fulfill({status:200, headers:{...h, 'content-type':'application/json'}, body:JSON.stringify(S)}); }
      return r.continue();
    });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror ' + e.message)); p.on('dialog', d => d.accept());
    await p.goto(ROOT + (o.app || '') + 'index.html');
    await p.evaluate(([S, DB]) => { localStorage.setItem('rf3_team_db', JSON.stringify({url:DB, key:'x'.repeat(40)})); localStorage.setItem('rf3_team_session', JSON.stringify({access_token:S.access_token, refresh_token:S.refresh_token, expires_at:Math.floor(Date.now() / 1000) + 3600, user:S.user})); }, [S, DB]);
    await p.reload(); await p.waitForTimeout(2200);
    if(o.hours !== undefined){ await p.evaluate(h => RF.Store.saveSetting({idleHours:h}), o.hours); await p.waitForTimeout(900); }
    return {ctx, p, calls};
  };
  const state = p => p.evaluate(() => ({signed:!!(localStorage.getItem('rf3_team_session') || sessionStorage.getItem('rf3_team_session')), login:!!document.querySelector('#rfLogin.on'), msg:(document.querySelector('#rfLoginMsg') || {}).textContent || ''}));
  const reopen = async (x, minsAgo, expired) => { await x.p.evaluate(([m, e]) => { localStorage.setItem('rf3_last_active', String(Date.now() - m * 60000)); if(e) ['localStorage', 'sessionStorage'].forEach(k => { const s = JSON.parse(window[k].getItem('rf3_team_session') || 'null'); if(s){ s.access_token = 'expired'; s.expires_at = 1; window[k].setItem('rf3_team_session', JSON.stringify(s)); } }); }, [minsAgo, expired]); x.calls.length = 0; await x.p.goto('about:blank'); await x.p.goBack().catch(() => {}); if(!x.p.url().startsWith(ROOT)) await x.p.goto(x.url); await x.p.waitForTimeout(2200); };
  const need = (ok, x) => { if(!ok) throw new Error(JSON.stringify(x)); };

  for(const app of ['', 'garage/', 'partner/', 'sme/', 'fleet/', 'fleet-global/']) await step((app || 'workshop') + ': closed for 3 days with a 1-hour limit → must sign in, and the server is told', async () => {
    const x = await phone({app, hours:1}); x.url = ROOT + app + 'index.html'; need((await state(x.p)).signed, 'not signed in at the start'); await reopen(x, 3 * 1440, true);
    const s = await state(x.p); need(!s.signed && s.login && /1 hour/.test(s.msg), s); need(x.calls.includes('refresh') && x.calls.includes('logout local ok') && !x.calls.some(c => /refused/.test(c)), x.calls); await x.ctx.close(); });
  await step('closed for 40 minutes with a 1-hour limit → still signed in', async () => { const x = await phone({hours:1}); x.url = ROOT + 'index.html'; await reopen(x, 40); const s = await state(x.p); need(s.signed && !s.login, s); await x.ctx.close(); });
  await step('no limit set (0) → stays signed in, as before', async () => { const x = await phone({hours:0}); x.url = ROOT + 'index.html'; await reopen(x, 30 * 1440); const s = await state(x.p); need(s.signed && !s.login, s); await x.ctx.close(); });
  await step('first opening after this update (no last-use time yet) → stays signed in', async () => { const x = await phone({hours:1}); await x.p.evaluate(() => localStorage.removeItem('rf3_last_active')); await x.p.addInitScript(() => {}); await x.p.reload(); await x.p.waitForTimeout(2000); const s = await state(x.p); need(s.signed && !s.login, s); await x.ctx.close(); });
  await step('a tap after the limit does not reset the clock', async () => { const x = await phone({hours:1}); await x.p.evaluate(() => localStorage.setItem('rf3_last_active', '1000')); await x.p.clock.install(); await x.p.reload(); await x.p.waitForTimeout(500); await x.p.mouse.click(200, 300); await x.p.clock.runFor(3000); await x.p.waitForTimeout(1200); const s = await state(x.p); need(!s.signed && s.login, s); await x.ctx.close(); });
  await step('app left open and unused past the limit → signed out', async () => { const x = await phone({hours:1}); await x.p.clock.install(); await x.p.reload(); await x.p.clock.runFor(3000); await x.p.waitForTimeout(800); need((await state(x.p)).signed, 'start'); for(let i = 0; i < 5; i++){ await x.p.clock.runFor(900000); await x.p.waitForTimeout(300); } const s = await state(x.p); need(!s.signed && s.login, s); await x.ctx.close(); });
  await step('using the app in another tab keeps this tab signed in', async () => { const x = await phone({hours:1}); await x.p.clock.install(); await x.p.reload(); await x.p.clock.runFor(3000); await x.p.waitForTimeout(800); for(let i = 0; i < 5; i++){ await x.p.evaluate(() => localStorage.setItem('rf3_last_active', String(Date.now()))); await x.p.clock.runFor(1500000); await x.p.waitForTimeout(200); } const s = await state(x.p); need(s.signed, s); await x.ctx.close(); });
  await step('signing in again after an automatic sign-out works', async () => { const x = await phone({hours:1}); x.url = ROOT + 'index.html'; await reopen(x, 300, true); await x.p.fill('#rfLoginEmail', 'boss@x.com'); await x.p.fill('#rfLoginPw', 'secret123'); await x.p.click('#rfLoginGo'); await x.p.waitForTimeout(2000); const s = await state(x.p); need(s.signed && !s.login, s); await x.p.reload(); await x.p.waitForTimeout(1500); need((await state(x.p)).signed, 'after reload'); await x.ctx.close(); });
  await step('sign out on all devices with an expired pass reaches the server', async () => { const x = await phone({}); await x.p.evaluate(() => { RF.Cloud.sess.access_token = 'expired'; RF.Cloud.sess.expires_at = 1; }); x.calls.length = 0; await x.p.evaluate(() => RF.Cloud.logout('global')); need(x.calls.join() === 'refresh,logout global ok', x.calls); await x.ctx.close(); });
  await step('no connection: signed out here, and the person is told the server was not reached', async () => { const x = await phone({}); x.ctx.offlineAuth = true; const r = await x.p.evaluate(() => RF.Cloud.logout('global')); need(r === false, r); await x.ctx.close(); });
  await browser.close(); console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
