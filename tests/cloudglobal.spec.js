// Multi-user test against the mock team database
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/garage/index.html';
const DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const mk = async (tag) => {
    const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_start','doc'); });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    page.on('dialog', d => d.accept());
    await page.goto(APP); await page.waitForTimeout(600);
    return page;
  };
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };
  const connectAndSignUp = async (p, name, email) => {
    await click(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(800);
  };
  const A = await mk('ADMIN'), B = await mk('TECH');

  await step('admin connects & signs up (first = admin)', async () => {
    await connectAndSignUp(A, 'Abiodun', 'boss@robotikfix.com');
    const vis = await A.isVisible('#rfLogin'); if(vis) throw new Error('login still showing: ' + await A.textContent('#rfLoginMsg'));
    const st = await A.textContent('#syncStatus'); if(!/Team database.*admin/.test(st)) throw new Error(st);
  });
  await step('admin sets up prices, stock and invoice', async () => {
    await A.evaluate(() => { RF.Store.put('labour', {name:'Wheel alignment (car / SUV)', price:15000, remindDays:180}); RF.Store.put('item', {name:'Brake pads (front) Corolla', costPrice:9000, sellPrice:15000, openingQty:5, reorderLevel:1}); });
    await click(A, '#tabDocBtn'); await A.selectOption('#docType', 'INVOICE'); await A.dispatchEvent('#docType', 'change');
    await A.fill('#custName', 'Dangote Logistics'); await A.fill('#custPhone', '08030001111'); await A.fill('#vehReg', 'APP 111 KJ');
    const d = A.locator('#partsTable .desc-input').first(); await d.fill('Brake pads (front) Corolla'); await d.dispatchEvent('change');
    const l = A.locator('#labourTable .desc-input').first(); await l.fill('Wheel alignment (car / SUV)'); await l.dispatchEvent('change');
    await click(A, '.bottombar .btn-save'); await A.waitForTimeout(1500);
    const no = await A.inputValue('#docNo'); if(no !== 'INV-' + new Date().getFullYear() + '-001') throw new Error(no);
    const kinds = [...mock.records.values()].map(r => r.kind).sort().join(','); if(!kinds.includes('doc') || !kinds.includes('stockmove') || !kinds.includes('reminder')) throw new Error(kinds);
  });
  await step('technician signs up -> waits for approval', async () => {
    await connectAndSignUp(B, 'Tunde', 'tunde@robotikfix.com');
    if(!(await B.isVisible('#rfPending'))) throw new Error('pending screen not shown');
  });
  await step('admin approves technician in Team → Users', async () => {
    await click(A, '#rfTab_team'); await click(A, '[data-seg=team][data-k=users]'); await A.waitForTimeout(500);
    await click(A, '[data-ua][data-on="1"]'); await A.waitForTimeout(500);
    const t = await A.textContent('#rfUsers'); if((t.match(/active/g) || []).length !== 2) throw new Error(t);
  });
  await step('technician enters with restricted role', async () => {
    await click(B, '#rfPendingCheck'); await B.waitForTimeout(1200);
    if(await B.isVisible('#rfLogin')) throw new Error('still blocked');
    if(await B.isVisible('#rfTab_money')) throw new Error('money tab visible to technician');
    const dis = await B.$eval('#docType option[value=INVOICE]', o => o.disabled); if(!dis) throw new Error('invoice not disabled');
    const docs = await B.evaluate(() => RF.Store.list('doc').length); if(docs !== 0) throw new Error('technician can see priced documents: ' + docs);
    const exp = await B.evaluate(() => RF.Store.list('reminder').length); if(exp !== 1) throw new Error('reminders ' + exp);
  });
  await step('technician saves a job card + clocks time', async () => {
    await click(B, '#tabDocBtn'); await B.fill('#custName', 'Walk-in'); await B.fill('#vehReg', 'KSF 9 AA');
    await click(B, '.bottombar .btn-save'); await B.waitForTimeout(400);
    if(await B.isVisible('#rcpOk')) throw new Error('reception asked before required fields');
    await B.fill('#vehKm', '84000'); await B.selectOption('#jcFuel', {index:2}); await B.fill('#jcComplaint', 'Brakes noisy'); await B.fill('#jcTech', 'Tunde');
    await click(B, '.bottombar .btn-save'); await B.waitForTimeout(400);
    if(!(await B.isVisible('#rcpOk'))) throw new Error('no reception checklist');
    await click(B, '#rcpOk'); if(!(await B.isVisible('#rcpOk'))) throw new Error('accepted unticked checklist');
    for(const cb of await B.$$('.rcp')) await cb.check();
    await click(B, '#rcpOk'); await B.waitForTimeout(1200);
    const rec = await B.evaluate(() => (RF.Store.list('doc')[0] || {}).jcReception); if(!rec || !rec.by) throw new Error('reception not stored');
    const no = await B.inputValue('#docNo'); if(!/^JC-\d{4}-001$/.test(no)) throw new Error(no);
    await click(B, '#rfStartBtn'); await B.fill('#rfF_0', 'Brake check'); await click(B, '#rfMs'); await B.waitForTimeout(800);
    const tl = [...mock.records.values()].filter(r => r.kind === 'timelog'); if(tl.length !== 1 || tl[0].data.userName !== 'Tunde') throw new Error(JSON.stringify(tl));
  });
  await step('technician cannot delete or write invoices (server enforces)', async () => {
    const invId = [...mock.records.values()].find(r => r.kind === 'doc' && r.data.type === 'INVOICE').id; const r = await B.evaluate(async id => await postToSheets({action:'delete', id}), invId);
    if(r.ok) throw new Error('delete allowed');
    const res = await fetch(DB + '/rest/v1/rf_records', {method:'POST', headers:{Authorization:'Bearer tok_' + mock.users[1].id, 'Content-Type':'application/json'}, body:JSON.stringify([{id:'hack', kind:'expense', data:{amount:1}, deleted:false}])});
    if(res.status !== 403) throw new Error('server allowed ' + res.status);
  });
  await step('admin sees technician work after sync', async () => {
    await A.evaluate(() => fetchRecordsCloud()); await A.waitForTimeout(800);
    const r = await A.evaluate(() => [RF.Store.list('doc').length, RF.Store.list('timelog').length]); if(r.join() !== '2,1') throw new Error(r.join());
  });
  await step('unique numbers when both save quotations', async () => {
    await A.evaluate(() => RF.Cloud.stopPolling());
    await mock.staff.forEach(s => { if(s.email.startsWith('tunde')) s.role = 'cashier'; });
    await B.evaluate(() => RF.Cloud.loadMe().then(() => {}));
    for(const p of [A, B]){ await click(p, '#tabDocBtn'); await p.evaluate(() => { window.__ac = window.askConfirm; window.askConfirm = () => Promise.resolve(true); }); await p.evaluate(() => newDocument()); await p.waitForTimeout(300); await p.evaluate(() => { document.querySelectorAll('#docType option').forEach(o => o.disabled = false); }); await p.selectOption('#docType', 'QUOTATION'); await p.dispatchEvent('#docType', 'change'); await p.fill('#custName', 'Q test'); }
    await Promise.all([A.click('.bottombar .btn-save'), B.click('.bottombar .btn-save')]); await A.waitForTimeout(1500);
    const a = await A.inputValue('#docNo'), b = await B.inputValue('#docNo'); if(a === b) throw new Error('duplicate ' + a);
    console.log('   numbers:', a, b);
  });
  await step('offline change is queued then sent', async () => {
    mock.setOffline(true);
    await A.evaluate(() => RF.Store.put('expense', {date:'2026-11-06', cat:'Diesel / fuel (generator)', amount:30000, desc:'offline test'}));
    await A.waitForTimeout(1200);
    const st = await A.textContent('#syncStatus'); if(!/Offline|waiting|Sending/.test(st)) throw new Error('status ' + st);
    if([...mock.records.values()].some(r => r.kind === 'expense')) throw new Error('should not have reached server');
    mock.setOffline(false);
    await A.evaluate(() => RF.Cloud.sync()); await A.waitForTimeout(1200);
    if(![...mock.records.values()].some(r => r.kind === 'expense')) throw new Error('not flushed');
    const st2 = await A.textContent('#syncStatus'); if(!/🟢/.test(st2)) throw new Error('status ' + st2);
  });
  await step('report photos shared to other device', async () => {
    await A.evaluate(() => { window.askConfirm = () => Promise.resolve(true); return newDocument(); }); await A.waitForTimeout(300);
    await A.selectOption('#docType', 'INSPECTION REPORT'); await A.dispatchEvent('#docType', 'change'); await A.fill('#custName', 'Photo test');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await A.setInputFiles('#rpPhotoInput', {name:'a.png', mimeType:'image/png', buffer:png}); await A.waitForTimeout(800);
    await click(A, '.bottombar .btn-save'); await A.waitForTimeout(2000);
    const ph = [...mock.records.values()].filter(r => r.kind === 'photo'); if(ph.length !== 1) throw new Error('photos on server ' + ph.length);
    const id = await A.evaluate(() => document.getElementById('docNo').dataset.savedId);
    await B.evaluate(() => fetchRecordsCloud()); await B.waitForTimeout(800);
    await B.evaluate(id => loadDoc(id), id); await B.waitForTimeout(1200);
    const n = await B.$$eval('#rpPhotoGrid img, .rp-photos img', x => x.length); if(n < 1) throw new Error('photo not shown on B');
  });
  await step('sign out / sign back in', async () => {
    await click(B, '#tabSyncBtn'); await click(B, '#rfSignOut'); await B.waitForTimeout(300);
    if(!(await B.isVisible('#rfLogin'))) throw new Error('no login after sign out');
    await B.fill('#rfLoginEmail', 'tunde@robotikfix.com'); await B.fill('#rfLoginPw', 'wrong'); await click(B, '#rfLoginGo'); await B.waitForTimeout(300);
    const m = await B.textContent('#rfLoginMsg'); if(!/Wrong/.test(m)) throw new Error(m);
    await B.fill('#rfLoginPw', 'secret123'); await click(B, '#rfLoginGo'); await B.waitForTimeout(1000);
    if(await B.isVisible('#rfLogin')) throw new Error('could not sign back in');
  });
  await A.screenshot({path:__dirname + '/shots/c1-admin.png'});
  await click(A, '#rfTab_team'); await click(A, '[data-seg=team][data-k=users]'); await A.waitForTimeout(500); await A.screenshot({path:__dirname + '/shots/c2-users.png'});
  await click(B, '#tabDocBtn'); await B.screenshot({path:__dirname + '/shots/c3-tech.png'});
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
