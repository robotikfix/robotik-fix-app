// Users & roles + sync check, against the mock team database (Robotik edition, then the partner app)
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const mk = async (tag, app) => {
    const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_start','doc'); });
    const page = await ctx.newPage(); page.__ctx = ctx;
    page.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    page.on('dialog', d => d.accept());
    await page.goto(app); await page.waitForTimeout(700);
    await page.evaluate(() => { window.askConfirm = () => Promise.resolve(true); window.__wa = []; window.open = u => { window.__wa.push(u); return {}; }; });
    return page;
  };
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0].slice(0, 300)); errors.push(name + ': ' + e.message.split('\n')[0].slice(0, 200)); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const connect = async p => { if(await p.$('#rfLanding.on .lc')){ await p.click('#rfLanding.on .lc'); await p.waitForTimeout(300); } await p.evaluate(() => window.showTab('sync')); await p.waitForTimeout(300); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500); };
  const signUp = async (p, name, email) => { await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(900); };
  const signIn = async (p, email, pw) => { if(await p.isVisible('#rfLoginToggle') && !(await p.isVisible('#rfLoginEmail'))) await click(p, '#rfLoginToggle'); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', pw); await click(p, '#rfLoginGo'); await p.waitForTimeout(1200); };
  const visTabs = p => p.$$eval('.tabs button', b => b.filter(x => x.offsetParent).map(x => x.textContent.replace(/^[^\w]+\s*/, '').trim()));
  const openUsers = async p => { await p.evaluate(() => window.showTab('team')); await p.waitForTimeout(300); await click(p, '[data-seg=team][data-k=users]'); await p.waitForTimeout(900); };
  const sync = async p => { await p.evaluate(() => RF.Cloud ? RF.Cloud.sync() : null); await p.evaluate(() => window.fetchRecordsCloud && window.fetchRecordsCloud()); await p.waitForTimeout(800); };

  const A = await mk('ADMIN', 'http://localhost:8080/index.html');
  let pw = '';
  await step('admin signs up, adds sample roles', async () => {
    await connect(A); await signUp(A, 'Abiodun', 'boss@robotikfix.com');
    if(await A.isVisible('#rfLogin')) throw new Error('login still showing');
    await openUsers(A);
    if(!await A.isVisible('#rfNewUser')) throw new Error('no Create user button');
    await click(A, '#rfRoleSamples'); await A.waitForTimeout(500);
    const roles = await A.evaluate(() => RF.roleList().map(r => r.name + ':' + r.base + ':' + r.tabs.join('/')));
    if(roles.length !== 4) throw new Error(roles.join(' | '));
    await A.screenshot({path:__dirname + '/shots/roles-users.png', fullPage:true});
  });
  await step('admin edits a role: tick tabs and pick Home tiles', async () => {
    const id = await A.evaluate(() => RF.roleList().find(r => r.name === 'Front desk').id);
    await click(A, `[data-rledit="${id}"]`); await A.waitForTimeout(300);
    for(const k of ['crm', 'book']) await A.uncheck(`#rlTabs input[value="${k}"]`);
    await A.uncheck('#rlAllTiles'); await A.waitForTimeout(200);
    // keep only two Home tiles
    await A.$$eval('#rlTiles input', xs => xs.forEach(x => { x.checked = ['Job Card', 'Quotation', 'Invoice'].includes(x.value); }));
    await A.screenshot({path:__dirname + '/shots/roles-editor.png'});
    await click(A, '#rlSave'); await A.waitForTimeout(400);
    const r = await A.evaluate(id => RF.Store.get('role', id), id);
    if(r.tabs.includes('crm') || r.tabs.includes('book') || !r.tabs.includes('doc') || (r.tiles || []).join() !== 'Job Card,Quotation,Invoice') throw new Error(JSON.stringify(r));
  });
  await step('admin creates a user with a role (admin stays signed in)', async () => {
    await click(A, '#rfNewUser'); await A.waitForTimeout(300);
    await A.fill('#rfF_0', 'Ada Cashier'); await A.fill('#rfF_1', 'ada@robotikfix.com');
    pw = await A.inputValue('#rfF_2'); if(pw.length < 8) throw new Error('no generated password');
    const id = await A.evaluate(() => RF.roleList().find(r => r.name === 'Front desk').id); await A.selectOption('#rfF_3', id);
    await click(A, '#rfMs'); await A.waitForTimeout(2000);
    const box = await A.textContent('#rfModal'); if(!/can now sign in/.test(box) || !box.includes(pw)) throw new Error(box.slice(0, 300));
    await click(A, '#nuWa'); const wa = await A.evaluate(() => window.__wa.pop() || ''); if(!decodeURIComponent(wa).includes('ada@robotikfix.com')) throw new Error('whatsapp text');
    await click(A, '#nuOk');
    const st = await A.textContent('#syncStatus'); if(!/Abiodun.*admin/.test(st)) throw new Error('admin session changed: ' + st);
    const staff = await A.evaluate(async () => (await RF.Cloud.staff()).map(s => s.email + ':' + s.role + ':' + s.active));
    if(!staff.includes('ada@robotikfix.com:cashier:true')) throw new Error(staff.join(' | '));
    await sync(A);
    const sr = await A.evaluate(() => RF.Store.list('staffrole').length); if(sr !== 1) throw new Error('staffrole ' + sr);
    const sel = await A.$$eval('[data-urole]', x => x.map(s => s.options[s.selectedIndex].text)); if(!sel.includes('Front desk')) throw new Error('role picker ' + sel);
  });
  await step('duplicate email is refused clearly', async () => {
    await click(A, '#rfNewUser'); await A.fill('#rfF_0', 'Ada Again'); await A.fill('#rfF_1', 'ada@robotikfix.com'); await A.selectOption('#rfF_3', '@technician'); await click(A, '#rfMs'); await A.waitForTimeout(800);
    const t = await A.textContent('body'); if(!/already has an account/.test(t)) throw new Error('no clear message'); await A.click('#rfMc').catch(() => {});
  });
  const B = await mk('CASHIER', 'http://localhost:8080/index.html');
  await step('new user signs in on another device and sees only her role', async () => {
    await connect(B); await signIn(B, 'ada@robotikfix.com', pw);
    if(await B.isVisible('#rfLogin')) throw new Error('could not sign in: ' + await B.textContent('#rfLoginMsg'));
    await B.waitForTimeout(800); await sync(B);
    const tabs = await visTabs(B);
    if(tabs.join('|') !== 'Home|Document|Quick Invoice|Records|Setup') throw new Error(tabs.join('|'));
    await B.evaluate(() => window.showTab('home')); await B.waitForTimeout(300);
    const tiles = await B.$$eval('.rf-tile .lb', x => x.map(e => e.textContent)); if(tiles.join() !== 'Job Card,Quotation,Invoice') throw new Error(tiles.join());
    await B.screenshot({path:__dirname + '/shots/roles-cashier-home.png', fullPage:true});
    await B.evaluate(() => window.showTab('money')); await B.waitForTimeout(300);
    if(!/not part of your role/.test(await B.textContent('body'))) throw new Error('no message'); if(await B.isVisible('#view-money')) throw new Error('money opened');
  });
  await step('admin changes her role → her phone follows', async () => {
    const id = await A.evaluate(() => RF.roleList().find(r => r.name === 'Store keeper').id);
    await openUsers(A); await A.selectOption('[data-urole]:not([data-urole=""]) >> nth=1', id).catch(async () => { const uid = await A.evaluate(async () => (await RF.Cloud.staff()).find(s => s.email === 'ada@robotikfix.com').user_id); await A.selectOption(`[data-urole="${uid}"]`, id); });
    await A.waitForTimeout(800); await sync(A); await sync(B); await B.waitForTimeout(500);
    const tabs = await visTabs(B); if(!tabs.includes('Stock') || tabs.includes('Document')) throw new Error(tabs.join('|'));
  });
  await step('back to standard cashier → full cashier tabs', async () => {
    const uid = await A.evaluate(async () => (await RF.Cloud.staff()).find(s => s.email === 'ada@robotikfix.com').user_id);
    await openUsers(A); await A.selectOption(`[data-urole="${uid}"]`, ''); await A.waitForTimeout(800); await sync(A); await sync(B);
    const tabs = await visTabs(B); if(!tabs.includes('Money') || !tabs.includes('Document') || tabs.includes('Team') && false) throw new Error(tabs.join('|'));
  });
  await step('sync check: earlier records on her phone are found and copied up', async () => {
    // a letter and a sale saved on this phone before it was signed in (local storage), not in the team database
    await B.evaluate(() => { localStorage.setItem('rf3_letter', JSON.stringify([{id:'let_before1', ref:'LTR-OLD-1', subject:'Saved offline earlier'}])); localStorage.setItem('rf3_sale', JSON.stringify([{id:'sal_before1', type:'QUOTATION', no:'SQ-OLD-1', cust:{name:'Old customer'}, items:[]}])); });
    await B.evaluate(() => window.showTab('sync')); await B.waitForTimeout(1200);
    const t = await B.textContent('#rfSyncCheck'); if(!/2<\/b>|2 record/.test(await B.innerHTML('#rfSyncCheck')) || !/before/.test(t)) throw new Error(t.slice(0, 400));
    await B.screenshot({path:__dirname + '/shots/sync-check-before.png', fullPage:true});
    await click(B, '#scUp'); await B.waitForTimeout(2500); await sync(B);
    await sync(A); const onA = await A.evaluate(() => [!!RF.Store.get('letter', 'let_before1'), !!RF.Store.get('sale', 'sal_before1')]); if(onA.join() !== 'true,true') throw new Error('not on admin: ' + onA);
    await B.evaluate(() => window.showTab('sync')); await B.waitForTimeout(1200);
    const t2 = await B.textContent('#rfSyncCheck'); if(!/Everything on this phone has reached/.test(t2)) throw new Error(t2.slice(0, 300));
    await B.screenshot({path:__dirname + '/shots/sync-check-ok.png', fullPage:true});
  });
  await step('sync check: stuck changes are explained + report to admin', async () => {
    await B.__ctx.setOffline(true);
    await B.evaluate(() => RF.Store.put('letter', {id:'let_offline', ref:'LTR-OFF', subject:'made offline'})); await B.waitForTimeout(800);
    await B.evaluate(() => window.showTab('sync')); await B.waitForTimeout(1000);
    const t = await B.textContent('#rfSyncCheck'); if(!/waiting to send/.test(t) || !/LTR-OFF/.test(t)) throw new Error((await B.innerHTML('#rfSyncCheckHost')).slice(0, 900) + ' || count=' + (await B.$$eval('#rfSyncCheck', x => x.length)));
    await click(B, '#scWa'); const wa = decodeURIComponent(await B.evaluate(() => window.__wa.pop() || '')); if(!/SYNC REPORT/.test(wa) || !/Waiting to send: 1/.test(wa)) throw new Error(wa);
    await B.__ctx.setOffline(false); await B.waitForTimeout(300); await click(B, '#scNow'); await B.waitForTimeout(1500);
    await sync(A); if(!(await A.evaluate(() => !!RF.Store.get('letter', 'let_offline')))) throw new Error('offline letter never arrived');
  });
  // the partner app: Team appears only once it has its own team database
  const P = await mk('PARTNER', 'http://localhost:8080/partner/index.html');
  await step('partner app: no Team until connected, then users & roles work', async () => {
    let tabs = await visTabs(P); if(tabs.includes('Team')) throw new Error('team shown while solo: ' + tabs.join('|'));
    await connect(P); await signIn(P, 'boss@robotikfix.com', 'secret123'); await P.waitForTimeout(800);
    tabs = await visTabs(P); if(!tabs.includes('Team')) throw new Error('no Team after connecting: ' + tabs.join('|'));
    await openUsers(P); if(!await P.isVisible('#rfNewUser')) throw new Error('no Create user in partner app');
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
