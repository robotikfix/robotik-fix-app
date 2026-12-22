// v11.2 MULTI-BRANCH ADD-ON against the team-database stand-in: the offer and the add-on key, online purchase, a second
// branch with its limits and store, a cashier limited to Ikeja (sees only Ikeja; new work saved in Ikeja), stock sent
// from the main branch and confirmed by Ikeja, closing the day, head-office approval, profit by branch, vehicle history.
const { chromium } = require('playwright'); const mock = require('./mock-supabase.js');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const BASE = process.env.RF_BASE || 'http://localhost:8080/', APP = BASE + 'index.html', DB = 'http://localhost:54321';
  const HQ = 'https://api-hq.robotikfix.com', errors = [];
  const mk = async tag => {
    const ctx = await browser.newContext({viewport:{width:430, height:900}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, DB);
      let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
      await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json|Content Security Policy/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    page.on('dialog', d => d.accept()); page.on('popup', p => p.close().catch(() => {}));
    await page.goto(APP); await page.waitForTimeout(600); return page;
  };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };
  const signUp = async (p, name, email) => {
    await click(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(900);
  };
  const branches = async p => { await p.evaluate(() => { window.showTab('system'); }); await p.waitForTimeout(400); await click(p, '#view-system [data-k=branches]'); await p.waitForTimeout(600); };
  const sub = async (p, k) => { await click(p, `[data-seg=brs][data-k=${k}]`); await p.waitForTimeout(500); };
  const sync = async p => { await p.evaluate(async () => { await RF.Cloud.sync(); }); await p.waitForTimeout(400); };
  const body = async p => (await p.textContent('#sysBody')).replace(/\s+/g, ' ');
  const t = new Date().toLocaleDateString('en-CA'), rec = (id, kind, data) => mock.records.set(id, {id, kind, deleted:false, rev:1, updated_at:mock.ts(), data});

  const A = await mk('HQ');
  await step('head office signs up and opens System → Branches: one branch, and the add-on offer', async () => {
    await signUp(A, 'Abiodun', 'boss@robotikfix.com');
    await branches(A); const b = await body(A);
    if(!/Multi-branch add-on/.test(b) || !/unlimited branches/.test(b) || !/0803 251 6258/.test(b)) throw new Error(b.slice(0, 400));
    if(!/7716553410469945622/.test(b)) throw new Error('garage ID not shown');
  });
  await step('without the add-on a second branch cannot be added', async () => {
    await sub(A, 'setup'); await click(A, '#brAdd');
    const tx = (await A.textContent('body')).replace(/\s+/g, ' '); if(!/needs the Multi-branch add-on/.test(tx)) throw new Error('no message');
  });
  await step('a wrong add-on key is refused with the reason', async () => {
    await branches(A); await sub(A, 'licence'); await A.fill('#brKey', 'RBK1.forged'); await click(A, '#brAct'); await A.waitForTimeout(500);
    if(mock.addon.row) throw new Error('accepted a forged key'); if(!/not issued by Robotik/.test(await A.textContent('body'))) throw new Error('no reason shown');
  });
  await step('the key from Robotik switches the add-on on until its date', async () => {
    await A.fill('#brKey', 'RBK1.TEST-2027-12-31-key'); await click(A, '#brAct'); await A.waitForTimeout(800);
    if(!mock.addon.row) throw new Error('not recorded'); await branches(A); await sub(A, 'licence');
    const b = await body(A); if(!/active/.test(b) || !/add-on key/.test(b)) throw new Error(b.slice(0, 300));
  });
  await step('head office adds the Ikeja branch with its limits; it gets its own store', async () => {
    await sub(A, 'setup'); await click(A, '#brAdd');
    const f = async (label, v) => { const id = await A.evaluate(l => { const lb = [...document.querySelectorAll('.modal label, label')].find(x => x.textContent.startsWith(l)); return lb && lb.getAttribute('for'); }, label); await A.fill('#' + id, v); };
    await f('Name', 'Ikeja'); await f('Short code', 'IKJ'); await f('Highest discount', '10'); await f('Expense limit', '50000'); await f('Refund limit', '20000');
    await click(A, '#rfMs'); await A.waitForTimeout(600); await sync(A);
    const br = [...mock.records.values()].find(r => r.kind === 'branch' && r.data.name === 'Ikeja'); if(!br || br.data.limits.discountPct !== 10 || N(br.data.limits.expense) !== 50000) throw new Error(JSON.stringify(br && br.data));
    const W = await A.evaluate(() => RF.Store.setting().warehouses || []); if(!W.some(w => w.id === br.id)) throw new Error('no store: ' + JSON.stringify(W));
    if(!/Ikeja/.test(await A.textContent('#rfBrChip').catch(() => '')) && !/Main/.test(await A.textContent('#rfBrChip'))) throw new Error('no branch chip');
  });
  function N(v){ return Number(v) || 0; }
  const ik = () => [...mock.records.values()].find(r => r.kind === 'branch' && r.data.name === 'Ikeja').id;

  // records: an invoice at the main branch, a job card at Ikeja, stock at the main branch
  rec('bInvM', 'doc', {type:'INVOICE', docNo:'INV-M1', date:t, custName:'Mr Ade', vehReg:'KJA 123 AB', grand:80000, labour:[{qty:1, desc:'Front pads', price:80000}], parts:[], paymentEntries:[{date:t, amount:80000, method:'Cash'}]});
  rec('bItem', 'item', {name:'Brake pads (front) Corolla', costPrice:9000, sellPrice:15000, openingQty:10});
  const B = await mk('IKEJA');
  await step('a cashier limited to Ikeja sees only Ikeja (database row security), and works at Ikeja', async () => {
    rec('bJcI', 'doc', {type:'JOB CARD', docNo:'JC-I1', branch:ik(), date:t, custName:'Mr Ade', vehReg:'KJA-123-AB', jcComplaint:'Noise from the front'});
    await signUp(B, 'Bola', 'bola@robotikfix.com');
    const s = mock.staff.find(x => x.email === 'bola@robotikfix.com'); Object.assign(s, {active:true, role:'cashier', branches:[ik()]});
    await B.reload(); await B.waitForTimeout(1500); await sync(B);
    const ids = await B.evaluate(() => RF.Store.list('doc').map(d => d.id)); if(ids.includes('bInvM') || !ids.includes('bJcI')) throw new Error(JSON.stringify(ids));
    const chip = await B.textContent('#rfBrChip'); if(!/Ikeja/.test(chip)) throw new Error(chip);
  });
  await step('new work from the Ikeja cashier is saved in Ikeja', async () => {
    await B.evaluate(() => RF.Store.put('expense', {id:'bExpI', date:new Date().toLocaleDateString('en-CA'), amount:4000, desc:'Water', method:'Cash'})); await sync(B);
    const e = mock.records.get('bExpI'); if(!e || e.data.branch !== ik()) throw new Error(JSON.stringify(e && e.data));
  });
  await step('the Ikeja cashier cannot change people\'s branches (head office only)', async () => {
    const s = mock.staff.find(x => x.email === 'bola@robotikfix.com');
    await B.evaluate(async id => { try{ await RF.Cloud.rest('PATCH', 'rf_staff?user_id=eq.' + id, {branches:null}, 'return=minimal'); }catch(e){} }, s.user_id);
    if(!s.branches || s.branches[0] !== ik()) throw new Error('changed');
  });
  await step('the main branch sends 4 brake pads to Ikeja; Ikeja confirms 4 arrived; each store is right', async () => {
    await sync(A); await branches(A); await sub(A, 'xfer'); await click(A, '#brSend');
    await A.selectOption('#rfF_0', 'bItem'); await A.selectOption('#rfF_1', ik());
    await A.fill('#rfF_2', '4'); await click(A, '#rfMs'); await A.waitForTimeout(500); await sync(A);
    const x = [...mock.records.values()].find(r => r.kind === 'bxfer'); if(!x || x.data.status !== 'sent' || x.data.from !== 'main') throw new Error(JSON.stringify(x && x.data));
    await sync(B); await branches(B); await sub(B, 'xfer'); if(!/Arriving \(1\)/.test(await body(B))) throw new Error(JSON.stringify(await B.evaluate(() => [RF.Store.list('bxfer'), RF.myBranches()])) + JSON.stringify(x.data));
    await click(B, '[data-bxok]'); await click(B, '#rfMs'); await B.waitForTimeout(400); await sync(B);
    const x2 = mock.records.get(x.id); if(x2.data.status !== 'received' || x2.data.receivedQty !== 4) throw new Error(JSON.stringify(x2.data));
    const moves = [...mock.records.values()].filter(r => r.kind === 'stockmove' && r.data.bxferId === x.id).map(r => r.data.wh + ':' + r.data.qty + ':' + r.data.branch).sort().join(',');
    if(moves !== ['main:-4:main', ik() + ':4:' + ik()].sort().join(',')) throw new Error(moves);
  });
  await step('Ikeja closes the day: cash expected vs counted, short by ₦500 needs a note', async () => {
    await B.evaluate(() => RF.Store.put('income', {id:'bIncI', date:new Date().toLocaleDateString('en-CA'), amount:20000, method:'Cash', desc:'Scrap sold'})); await sync(B);
    await branches(B); await sub(B, 'day'); const b = await body(B); if(!/Should be in the till\s*₦16,000/.test(b)) throw new Error(b.slice(0, 400));
    await B.fill('#brCount', '15500'); await click(B, '#brClose'); if(mock.records.has('cc_' + ik() + '_' + t)) throw new Error('closed without a note');
    await B.fill('#brNote', 'Paid a boy for washing'); await click(B, '#brClose'); await sync(B);
    const c = mock.records.get('cc_' + ik() + '_' + t); if(!c || c.data.diff !== -500 || c.data.expected !== 16000 || c.data.branch !== ik()) throw new Error(JSON.stringify(c && c.data));
  });
  await step('head office approves an Ikeja expense that was over its limit', async () => {
    rec('bExpBig', 'expense', {date:t, amount:120000, desc:'Compressor repair', branch:ik(), hoStatus:'pending'});
    await sync(A); await branches(A); await sub(A, 'appr'); if(!/Compressor repair/.test(await body(A))) throw new Error(await body(A));
    await click(A, '[data-apok]'); await sync(A); const e = mock.records.get('bExpBig'); if(e.data.hoStatus !== 'approved' || !e.data.hoBy) throw new Error(JSON.stringify(e.data));
  });
  await step('the main branch charges Ikeja ₦15,000; Ikeja accepts; head office settles; profit by branch moves it', async () => {
    await branches(A); await sub(A, 'chg'); await click(A, '#chNew');
    await A.selectOption('#rfF_0', 'main'); await A.selectOption('#rfF_1', ik()); await A.fill('#rfF_2', '15000'); await A.fill('#rfF_3', 'Alignment for an Ikeja customer'); await click(A, '#rfMs'); await sync(A);
    const c = [...mock.records.values()].find(r => r.kind === 'bcharge'); if(!c || c.data.status !== 'raised' || c.data.to !== ik()) throw new Error(JSON.stringify(c && c.data));
    await sync(B); await branches(B); await sub(B, 'chg'); if(!/To accept \(1\)/.test(await body(B))) throw new Error(await body(B));
    await click(B, '[data-chok]'); await sync(B); if(mock.records.get(c.id).data.status !== 'accepted') throw new Error('not accepted');
    await sync(A); await branches(A); await sub(A, 'appr'); await click(A, '[data-chset]'); await sync(A);
    if(mock.records.get(c.id).data.status !== 'settled') throw new Error('not settled');
    const f = await A.evaluate(() => RF.brFigures(new Date().toLocaleDateString('en-CA').slice(0, 7) + '-01', new Date().toLocaleDateString('en-CA')));
    const m = f.find(x => x.id === 'main'), i = f.find(x => x.id !== 'main'); if(m.chIn !== 15000 || i.chOut !== 15000) throw new Error(JSON.stringify(f));
  });
  await step('a debt written off within the limit closes the invoice balance with a "Write-off" entry', async () => {
    rec('bInvI2', 'doc', {type:'INVOICE', docNo:'INV-I2', date:t, branch:ik(), custName:'Mr Ola', grand:10000, paymentEntries:[]});
    await sync(B); await branches(B); await sub(B, 'wo'); await click(B, '#woNew');
    await B.selectOption('#rfF_0', 'bInvI2'); await B.fill('#rfF_1', '10000'); await B.fill('#rfF_2', 'Customer died'); await click(B, '#rfMs'); await B.waitForTimeout(400); await sync(B);
    const inv = mock.records.get('bInvI2'); const p = (inv.data.paymentEntries || []).find(x => x.method === 'Write-off'); if(!p || p.amount !== 10000) throw new Error(JSON.stringify(inv.data.paymentEntries));
    if(![...mock.records.values()].some(r => r.kind === 'writeoff' && r.data.docId === 'bInvI2' && r.data.branch === ik())) throw new Error('no write-off record');
  });
  await step('the overview shows each branch and the total; Ikeja sees only Ikeja', async () => {
    await branches(A); await sub(A, 'over'); const b = await body(A);
    if(!/Main branch/.test(b) || !/Ikeja/.test(b) || !/Total/.test(b) || !/₦80,000/.test(b)) throw new Error(b.slice(0, 500));
    if(!/short ₦500/.test(b)) throw new Error('day close not shown to head office');
    await branches(B); const b2 = await body(B); if(/Main branch/.test(b2.split('Recent day closes')[0])) throw new Error('Ikeja sees the main branch: ' + b2.slice(0, 300));
  });
  await step('Ikeja sees the vehicle\'s history from both branches (work done, no prices)', async () => {
    await branches(B); await sub(B, 'veh'); await B.fill('#brPlate', 'kja 123 ab'); await click(B, '#brFind'); await B.waitForTimeout(1500);
    const o = (await B.textContent('#brVehOut')).replace(/\s+/g, ' '); if(!/INV-M1/.test(o) || !/JC-I1/.test(o) || !/Front pads/.test(o) || /80,000/.test(o)) throw new Error('[' + o + '] ' + (await body(B)).slice(0, 300));
  });
  await step('head office limits a person to a branch from Branches & people', async () => {
    await branches(A); await sub(A, 'setup'); await A.waitForTimeout(600);
    const s = mock.staff.find(x => x.email === 'bola@robotikfix.com'); s.branches = null;
    await branches(A); await sub(A, 'setup'); await A.waitForTimeout(600);
    await click(A, `[data-brp="${s.user_id}"]`); await A.uncheck('#brAll'); await A.check(`[data-bpk="${ik()}"]`); await click(A, '#brPs'); await A.waitForTimeout(500);
    if(!s.branches || s.branches.join() !== ik()) throw new Error(JSON.stringify(s.branches));
  });
  await step('renewing online: Paystack checkout, then "I have paid" brings the key and records it', async () => {
    mock.addon.row = null; await branches(A); await sub(A, 'licence');
    if(!/₦250,000/.test(await body(A))) throw new Error('price not shown');
    await click(A, '#brBuy'); await A.waitForTimeout(500); await click(A, '#brGot'); await A.waitForTimeout(500);
    if(mock.addon.row) throw new Error('active before paying');
    mock.addon.paid = true; await click(A, '#brGot'); await A.waitForTimeout(800);
    if(!mock.addon.row || mock.addon.row.source !== 'online') throw new Error(JSON.stringify(mock.addon.row));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close(); process.exit(0);
})();
