// v10.6.4: two-step sign-in (authenticator codes, Supabase Auth MFA) against the test team database.
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n + ': ' + e.message.split('\n')[0]); } };
  const mk = async tag => {
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    p.on('dialog', d => d.accept());
    await p.goto(APP); await p.waitForTimeout(700); return p;
  };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const connect = async p => { await c(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await c(p, '#rfConnectTeam'); await p.waitForTimeout(500); };
  const signIn = async (p, email) => { await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await p.click('#rfLoginGo'); await p.waitForTimeout(700); };
  const security = async p => { await p.evaluate(() => showTab('system')); await p.waitForTimeout(400); await c(p, '[data-seg=system][data-k=security]'); await p.waitForTimeout(600); };
  const toastTxt = p => p.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' | '));
  const secretOf = email => { const u = mock.users.find(x => x.email === email); const f = mock.mfa.factors.filter(x => x.user_id === u.id).pop(); return f && f.secret; };

  const A = await mk('ADMIN'); await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await connect(A); await c(A, '#rfLoginToggle'); await A.fill('#rfLoginName', 'Boss'); await A.fill('#rfLoginEmail', 'boss@x.com'); await A.fill('#rfLoginPw', 'secret123'); await c(A, '#rfLoginGo'); await A.waitForTimeout(1200);

  await step('security page shows two-step sign-in, off by default', async () => {
    await security(A); const t = await A.textContent('#view-system');
    if(!/Two-step sign-in[\s\S]*Your account: off/.test(t)) throw new Error(t.slice(0, 300));
    if(!(await A.isVisible('#tsOn')) || !(await A.isVisible('#tsReq'))) throw new Error('switch or admin option missing');
  });
  await step('switch on: the app shows the QR code and key; a wrong code is refused, the right one turns it on', async () => {
    await c(A, '#tsOn'); await A.waitForTimeout(500);
    const m = await A.textContent('#rfModal'); if(!/Set up two-step sign-in[\s\S]*Key:/.test(m) || !(await A.$('#rfModal img[alt^="QR code"]'))) throw new Error(m.slice(0, 200));
    await A.fill('#tsCode', '000000'); await c(A, '#tsOk'); await A.waitForTimeout(500);
    if(!/not right/.test(await A.textContent('#tsMsg'))) throw new Error('wrong code not refused: ' + await A.textContent('#rfModal'));
    await A.fill('#tsCode', mock.totp(secretOf('boss@x.com'))); await c(A, '#tsOk'); await A.waitForTimeout(800);
    if(!/Two-step sign-in is on/.test(await toastTxt(A))) throw new Error(await toastTxt(A));
    if(!/Your account: on/.test(await A.textContent('#view-system'))) throw new Error('state not updated');
    if(!mock.mfa.factors.some(f => f.status === 'verified')) throw new Error('factor not verified');
  });
  await step('sign in again: after the password the app asks for the code; with it, the admin is in', async () => {
    await c(A, '#secOut'); await A.waitForTimeout(800); if(!(await A.isVisible('#rfLogin'))) throw new Error('not signed out');
    await signIn(A, 'boss@x.com'); await A.waitForTimeout(300);
    if(!/Sign-in code/.test(await A.textContent('#rfModal'))) throw new Error('no code prompt');
    await A.fill('#tsCode', '123123'); await c(A, '#tsOk'); await A.waitForTimeout(500);
    if(!/not right/.test(await A.textContent('#tsMsg'))) throw new Error('wrong code accepted');
    await A.fill('#tsCode', mock.totp(secretOf('boss@x.com'))); await c(A, '#tsOk'); await A.waitForTimeout(1500);
    if(await A.isVisible('#rfLogin')) throw new Error('still on the sign-in screen: ' + await A.textContent('#rfLoginMsg'));
    const s = await A.evaluate(() => JSON.parse(sessionStorage.getItem('rf3_team_session') || localStorage.getItem('rf3_team_session') || '{}').access_token || '');
    if(!/^tok2_/.test(s)) throw new Error('session is not code-confirmed: ' + s.slice(0, 8));
  });
  await step('cancelling the code leaves the person signed out', async () => {
    await security(A); await c(A, '#secOut'); await A.waitForTimeout(800);
    await signIn(A, 'boss@x.com'); await A.waitForTimeout(300); await c(A, '#tsNo'); await A.waitForTimeout(800);
    if(!(await A.isVisible('#rfLogin'))) throw new Error('signed in without the code');
    if(!/code from your authenticator app is needed/.test(await A.textContent('#rfLoginMsg'))) throw new Error(await A.textContent('#rfLoginMsg'));
    await signIn(A, 'boss@x.com'); await A.waitForTimeout(300); await A.fill('#tsCode', mock.totp(secretOf('boss@x.com'))); await c(A, '#tsOk'); await A.waitForTimeout(1500);
    if(await A.isVisible('#rfLogin')) throw new Error('could not sign back in');
  });
  await step('the admin requires two-step sign-in for everyone', async () => {
    await security(A); await A.check('#tsReq'); await A.waitForTimeout(800);
    if(!mock.mfa.required) throw new Error('not required in the database');
    if(!/required for everyone/.test(await toastTxt(A))) throw new Error(await toastTxt(A));
    if(await A.isVisible('#tsOff')) throw new Error('switch-off offered while required');
  });
  const B = await mk('CASHIER');
  await step('a colleague without codes is asked to set them up at sign-in, and gets in only after doing so', async () => {
    await connect(B); await c(B, '#rfLoginToggle'); await B.fill('#rfLoginName', 'Cash'); await B.fill('#rfLoginEmail', 'cash@x.com'); await B.fill('#rfLoginPw', 'secret123'); await c(B, '#rfLoginGo'); await B.waitForTimeout(800);
    const u = mock.users.find(x => x.email === 'cash@x.com'); const s = mock.staff.find(x => x.user_id === u.id); s.role = 'cashier'; s.active = true;
    await B.reload(); await B.waitForTimeout(1200); if(await B.isVisible('#rfLoginEmail')) await signIn(B, 'cash@x.com'); await B.waitForTimeout(800);
    if(!/Your company requires two-step sign-in/.test(await B.textContent('#rfModal'))) throw new Error('no forced set-up: ' + (await B.textContent('body')).slice(0, 200));
    await B.fill('#tsCode', mock.totp(secretOf('cash@x.com'))); await c(B, '#tsOk'); await B.waitForTimeout(1500);
    if(await B.isVisible('#rfLogin')) throw new Error('not let in after setting up');
    if(!/Team database.*cashier/.test(await B.textContent('#syncStatus'))) throw new Error(await B.textContent('#syncStatus'));
  });
  await step('a colleague who refuses to set it up is signed out', async () => {
    mock.mfa.factors = mock.mfa.factors.filter(f => f.user_id !== mock.users.find(x => x.email === 'cash@x.com').id);
    await B.evaluate(() => { sessionStorage.removeItem('rf3_team_session'); localStorage.removeItem('rf3_team_session'); });   // a new password-only sign-in
    await B.reload(); await B.waitForTimeout(1500); if(await B.isVisible('#rfLoginEmail')) await signIn(B, 'cash@x.com'); await B.waitForTimeout(600);
    if(!(await B.isVisible('#tsNo'))) throw new Error('no set-up prompt'); await c(B, '#tsNo'); await B.waitForTimeout(800);
    if(!(await B.isVisible('#rfLogin'))) throw new Error('still signed in');
    if(!/requires two-step sign-in/.test(await B.textContent('#rfLoginMsg'))) throw new Error(await B.textContent('#rfLoginMsg'));
  });
  await step('without the requirement, the switch-off is offered and works (with a code)', async () => {
    await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); }); await security(A); await A.uncheck('#tsReq'); await A.waitForTimeout(800); if(mock.mfa.required) throw new Error('still required');
    await c(A, '#tsOff'); await A.waitForTimeout(800);
    if(await A.isVisible('#tsCode')){ await A.fill('#tsCode', mock.totp(secretOf('boss@x.com'))); await c(A, '#tsOk'); await A.waitForTimeout(800); }
    if(!/Your account: off/.test(await A.textContent('#view-system'))) throw new Error('not off');
  });
  await step('a busy shared network: the Supabase limit is explained in plain words', async () => {
    const P = await mk('busy'); await connect(P); await P.waitForTimeout(500);
    await signIn(P, 'busy@x.com');
    const t = (await P.textContent('#rfLoginMsg').catch(() => '')) + ' ' + await toastTxt(P);
    if(!/Too many sign-ins from this network/.test(t)) throw new Error('message: ' + t.slice(0, 160));
  });
  await step('on a database without the 10.6.4 update the security screen says so', async () => {
    mock.mfa.absent = true; await security(A);
    if(!/Needs the 10\.6\.4 database update \(script 21\)/.test(await A.textContent('#view-system'))) throw new Error('no message'); mock.mfa.absent = false;
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
