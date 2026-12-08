// v10.6 reliability: three phones on one team database, two of them offline at once.
// Checks: offline work is queued per phone, survives the app being closed, is sent exactly once on reconnect
// (no duplicates, nothing lost), clashing edits are kept as conflicts (never silently overwritten),
// numbered documents are not given numbers offline, and all phones end up with the same records.
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const quiet = /html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|Failed to fetch|NetworkError|net::/i;
  const open = async (ctx, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if(m.type() === 'error' && !quiet.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    p.on('dialog', d => d.accept()); await p.goto(APP); await p.waitForTimeout(700); return p; };
  const mk = async tag => { const ctx = await browser.newContext({viewport:{width:390, height:844}});
    await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    return {ctx, p:await open(ctx, tag), tag}; };
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };
  const signUp = async (p, name, email) => { await click(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(800); };
  const quietApp = p => p.evaluate(() => { RF.Cloud.stopPolling(); window.askConfirm = () => Promise.resolve(true); });
  const server = kind => [...mock.records.values()].filter(r => r.kind === kind && !r.deleted);
  const pending = p => p.evaluate(async () => (await RF.Cloud.myOutbox()).length);

  const A = await mk('ADMIN'), B = await mk('PHONE-B'), C = await mk('PHONE-C');
  await signUp(A.p, 'Abiodun', 'boss@rf.com'); await signUp(B.p, 'Bola', 'bola@rf.com'); await signUp(C.p, 'Chidi', 'chidi@rf.com');
  mock.staff.forEach(s => { if(s.email !== 'boss@rf.com'){ s.active = true; s.role = 'cashier'; } });
  for(const x of [B, C]){ await x.p.evaluate(() => RF.Cloud.loadMe()); await x.p.reload(); await x.p.waitForTimeout(1200); }
  for(const x of [A, B, C]) await quietApp(x.p);

  await step('all three phones start from the same shared item', async () => {
    await A.p.evaluate(async () => { RF.Store.put('item', {id:'shared1', name:'Brake pads Hilux', costPrice:12000, sellPrice:20000, openingQty:8, reorderLevel:2}); await RF.Cloud.flush(); });
    for(const x of [B, C]){ await x.p.evaluate(() => RF.Cloud.sync()); await x.p.waitForTimeout(500); }
    const seen = await Promise.all([B, C].map(x => x.p.evaluate(() => (RF.Store.get('item', 'shared1') || {}).sellPrice)));
    if(seen.join() !== '20000,20000') throw new Error('phones see ' + seen.join());
  });

  await step('two phones offline: work is kept on each phone, nothing reaches the server', async () => {
    await B.ctx.setOffline(true); await C.ctx.setOffline(true);
    for(const [x, who] of [[B, 'B'], [C, 'C']]){
      await x.p.evaluate(who => { for(let i = 1; i <= 12; i++) RF.Store.put('expense', {id:'exp-' + who + '-' + i, date:'2026-12-08', cat:'Transport', amount:1000 * i, desc:'offline ' + who + i}); }, who);
      await x.p.evaluate(who => RF.Store.put('customer', {id:'cus-' + who, name:'Customer from phone ' + who, phone:'0803000000' + (who === 'B' ? 1 : 2)}), who);
    }
    // both offline phones and the online admin change the same item
    await B.p.evaluate(() => RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'shared1'), {sellPrice:21000})));
    await C.p.evaluate(() => RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'shared1'), {name:'Brake pads Hilux (OEM)'})));
    await A.p.evaluate(async () => { RF.Store.put('item', Object.assign({}, RF.Store.get('item', 'shared1'), {sellPrice:22500})); await RF.Cloud.flush(); });
    await B.p.waitForTimeout(800);
    const n = [await pending(B.p), await pending(C.p)]; if(n.join() !== '14,14') throw new Error('queued ' + n.join());
    if(server('expense').length || server('customer').length) throw new Error('offline work reached the server');
    const st = await B.p.textContent('#syncStatus'); if(!/Offline|waiting|Sending|unsent|not sent/i.test(st)) throw new Error('status does not show unsent work: ' + st);
    const local = await B.p.evaluate(() => RF.Store.list('expense').filter(e => /^exp-B-/.test(e.id)).length); if(local !== 12) throw new Error('phone B shows ' + local);
  });

  await step('numbered documents are not given a number offline (no duplicate numbers later)', async () => {
    await click(B.p, '#tabDocBtn'); await B.p.evaluate(() => newDocument()); await B.p.waitForTimeout(300);
    await B.p.selectOption('#docType', 'QUOTATION'); await B.p.dispatchEvent('#docType', 'change'); await B.p.fill('#custName', 'Offline quote'); await B.p.fill('#vehReg', 'LND 1 AB');
    await click(B.p, '.bottombar .btn-save'); await B.p.waitForTimeout(900);
    if(server('doc').length) throw new Error('document reached server offline');
    const msg = await B.p.evaluate(() => [...document.querySelectorAll('.toast, #toast, .rf-toast')].map(t => t.textContent).join(' '));
    if(!/No internet/i.test(msg)) throw new Error('user not told why it was not saved: ' + msg.slice(0, 160));
    if(mock.records.size && [...mock.records.values()].some(r => r.kind === 'doc')) throw new Error('number used offline');
    const saved = await B.p.evaluate(() => RF.Store.list('doc').filter(d => d.custName === 'Offline quote').length); if(saved) throw new Error('document saved without a number');
  });

  await step('phone B is closed while offline; its queue survives the restart', async () => {
    await B.p.close(); await B.ctx.setOffline(false);
    B.p = await open(B.ctx, 'PHONE-B2'); await quietApp(B.p); await B.p.waitForTimeout(400);
    // the restart may already have sent the queue; either way nothing may be lost
    const left = await pending(B.p), sent = server('expense').filter(r => /^exp-B-/.test(r.id)).length;
    if(left + sent < 12) throw new Error('queue lost on restart: pending ' + left + ', sent ' + sent);
  });

  await step('both phones reconnect at once: every record arrives exactly once', async () => {
    await C.ctx.setOffline(false);
    // a nervous user taps sync twice on each phone at the same moment
    await Promise.all([B.p.evaluate(() => Promise.all([RF.Cloud.sync(), RF.Cloud.sync()])), C.p.evaluate(() => Promise.all([RF.Cloud.sync(), RF.Cloud.flush()]))]);
    for(let i = 0; i < 20 && ((await pending(B.p)) + (await pending(C.p))); i++){ await B.p.evaluate(() => RF.Cloud.flush()); await C.p.evaluate(() => RF.Cloud.flush()); await B.p.waitForTimeout(250); }
    const exp = server('expense'), ids = exp.map(r => r.id), descs = exp.map(r => r.data.desc);
    if(exp.length !== 24) throw new Error('server has ' + exp.length + ' expenses, expected 24');
    if(new Set(ids).size !== 24 || new Set(descs).size !== 24) throw new Error('duplicates on server');
    const bad = exp.filter(r => r.rev !== 1); if(bad.length) throw new Error('records written more than once: ' + bad.map(r => r.id + '@' + r.rev).join());
    if(server('customer').length !== 2) throw new Error('customers ' + server('customer').length);
    const n = [await pending(B.p), await pending(C.p)]; if(n.join() !== '0,0') throw new Error('still queued ' + n.join());
  });

  await step('clashing edits to the shared item are kept as conflicts, not overwritten', async () => {
    const r = mock.records.get('shared1');
    if(r.data.sellPrice !== 22500 || r.data.name !== 'Brake pads Hilux') throw new Error('server copy overwritten: ' + JSON.stringify({p:r.data.sellPrice, n:r.data.name}));
    const mine = mock.conflicts.filter(c => c.record_id === 'shared1');
    if(mine.length !== 2) throw new Error('conflicts kept ' + mine.length);
    const inc = mine.map(c => c.incoming_data.sellPrice + '|' + c.incoming_data.name).sort().join(' ; ');
    if(!/21000\|Brake pads Hilux/.test(inc) || !/20000\|Brake pads Hilux \(OEM\)/.test(inc)) throw new Error('wrong versions kept: ' + inc);
    for(const x of [B, C]){ const v = await x.p.evaluate(() => RF.Store.get('item', 'shared1')); if(v.sellPrice !== 22500 || v.name !== 'Brake pads Hilux') throw new Error(x.tag + ' still shows its refused edit'); }
  });

  await step('admin sees both conflicts to resolve', async () => {
    await A.p.evaluate(() => showTab('system')); await A.p.waitForTimeout(300); await click(A.p, '[data-seg=system][data-k=conflicts]'); await A.p.waitForTimeout(700);
    const t = await A.p.textContent('#view-system'); if(!/Brake pads Hilux/.test(t)) throw new Error('conflict list: ' + t.slice(0, 200));
  });

  await step('all three phones end with identical records', async () => {
    for(const x of [A, B, C]){ await x.p.evaluate(() => RF.Cloud.sync()); await x.p.waitForTimeout(600); }
    const snap = await Promise.all([A, B, C].map(x => x.p.evaluate(() => JSON.stringify({
      e:RF.Store.list('expense').map(e => e.id + ':' + e.amount).sort(), c:RF.Store.list('customer').map(c => c.id).sort(),
      i:(({name, sellPrice}) => ({name, sellPrice}))(RF.Store.get('item', 'shared1')) }))));
    if(snap[0] !== snap[1] || snap[1] !== snap[2]) throw new Error('phones differ:\n' + snap.map(s => s.slice(0, 160)).join('\n'));
    if(JSON.parse(snap[0]).e.length !== 24) throw new Error('phones have ' + JSON.parse(snap[0]).e.length + ' expenses');
  });

  await step('the quotation saves with a unique number once back online', async () => {
    await click(B.p, '#tabDocBtn'); await B.p.evaluate(() => newDocument()); await B.p.waitForTimeout(300);
    await C.p.evaluate(() => showTab('doc')); await C.p.evaluate(() => newDocument()); await C.p.waitForTimeout(300);
    for(const x of [B, C]){ await x.p.selectOption('#docType', 'QUOTATION'); await x.p.dispatchEvent('#docType', 'change'); await x.p.fill('#custName', 'Quote ' + x.tag); await x.p.fill('#vehReg', 'LND 2 AB'); }
    await Promise.all([B.p.click('.bottombar .btn-save'), C.p.click('.bottombar .btn-save')]); await B.p.waitForTimeout(1500);
    const a = await B.p.inputValue('#docNo'), b = await C.p.inputValue('#docNo');
    if(!/^QT-\d{4}-\d+$/.test(a) || !/^QT-\d{4}-\d+$/.test(b) || a === b) throw new Error('numbers ' + a + ' / ' + b);
  });

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
