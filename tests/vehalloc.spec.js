// v10.6 Fleet Manager: vehicle allocation — pool vehicles, assigned vehicles, entitled staff with personal
// request links (line manager first, then fleet manager), and the request page itself.
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const crypto = require('crypto');
const DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], quiet = /Failed to load resource|ERR_|sw\.js/i;
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('app pageerror: ' + e.message)); F.on('console', m => { if(m.type() === 'error' && !quiet.test(m.text())) errors.push('app console: ' + m.text()); });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}, open(){}}, focus(){}}; }; window.askConfirm = () => Promise.resolve(true); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n + ': ' + e.message.split('\n')[0]); } };
  const closeM = () => F.evaluate(() => document.getElementById('rfModal') && document.getElementById('rfModal').classList.remove('on'));
  const view = () => F.textContent('#view-fpool');
  const ids = await F.evaluate(() => { const S = RF.Store;
    const d = S.put('fdriver', {name:'Musa Driver', licExp:'2030-01-01', licClass:'E', phone:'08031112222'});
    const v1 = S.put('truck', {plate:'KJA 101 AA', model:'Toyota Corolla', type:'Car', status:'active', addedKm:10000, addedDate:'2026-01-01'});
    const v2 = S.put('truck', {plate:'LND 202 BB', model:'Toyota Hiace', type:'Bus', status:'active', addedKm:20000, addedDate:'2026-01-01'});
    const v3 = S.put('truck', {plate:'ABC 303 CC', model:'Toyota Land Cruiser', type:'SUV', status:'active', addedKm:5000, addedDate:'2026-01-01'});
    return {d:d.id, v1:v1.id, v2:v2.id, v3:v3.id}; });

  await step('the Bookings tab is now Vehicle allocation with four sections', async () => {
    const lbl = await F.textContent('#rfTab_fpool'); if(!/Vehicle allocation/.test(lbl)) throw new Error(lbl);
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(300);
    const segs = await F.$$eval('[data-seg=va]', x => x.map(e => e.textContent)); if(segs.join('|') !== 'Requests|Pool|Assigned|Staff') throw new Error(segs.join('|'));
  });
  await step('entitled staff: add a line manager and a staff member who reports to them', async () => {
    await F.click('[data-seg=va][data-k=staff]'); await F.waitForTimeout(200); await F.click('#vaStNew'); await F.waitForTimeout(200);
    await F.fill('#rfF_0', 'Ngozi Okafor'); await F.fill('#rfF_1', 'Sales'); await F.fill('#rfF_2', 'Head of Sales'); await F.fill('#rfF_3', '08030000001'); await F.click('#rfMs'); await F.waitForTimeout(300);
    await F.click('#vaStNew'); await F.waitForTimeout(200);
    await F.fill('#rfF_0', 'Tayo Adeyemi'); await F.fill('#rfF_1', 'Sales'); await F.fill('#rfF_2', 'Sales Officer'); await F.fill('#rfF_3', '08030000002');
    const lmId = await F.evaluate(() => RF.Store.list('fstaff').find(s => s.name === 'Ngozi Okafor').id); await F.selectOption('#rfF_5', lmId); await F.click('#rfMs'); await F.waitForTimeout(300);
    const t = await view(); if(!/Tayo Adeyemi[\s\S]*Line manager: Ngozi Okafor/.test(t) || !/No link yet/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('without the Fleet Cloud the app explains that links need it', async () => {
    const t = await view(); if(!/Connect the app to the Fleet Cloud to send links/.test(t)) throw new Error('no hint');
    const id = await F.evaluate(() => RF.Store.list('fstaff')[0].id); await F.evaluate(id => RF.sendLink(id), id); await F.waitForTimeout(200);
    if(await F.isVisible('#vrL')) throw new Error('link shown without a cloud');
  });
  await step('the request link holds a long random key; only its fingerprint is stored', async () => {
    const r = await F.evaluate(() => { RF.Cloud.cfg = {url:'https://abc.supabase.co', key:'sb_publishable_x'}; const l = RF.vrLink('T'.repeat(32)); RF.Cloud.cfg = null; return l; });
    if(!/\/fleet\/request\.html#u=https%3A%2F%2Fabc\.supabase\.co&k=sb_publishable_x&t=T{32}$/.test(r)) throw new Error(r);
    const src = await F.evaluate(() => JSON.stringify(RF.Store.list('fstaff'))); if(/token"|"t":/.test(src)) throw new Error('plain key stored');
  });
  await step('pool vehicles: mark two, see free / out; assigned vehicles are never offered for requests', async () => {
    await F.click('[data-seg=va][data-k=pool]'); await F.waitForTimeout(200);
    await F.selectOption('#vaPoolAdd', ids.v1); await F.waitForTimeout(250); await F.selectOption('#vaPoolAdd', ids.v2); await F.waitForTimeout(250);
    const t = await view(); if(!/KJA 101 AA[\s\S]*Free/.test(t) || !/LND 202 BB/.test(t)) throw new Error(t.slice(0, 300));
    const pool = await F.evaluate(() => RF.Store.list('truck').filter(t => t.pool).length); if(pool !== 2) throw new Error('pool ' + pool);
    const hist = await F.evaluate(() => RF.Store.list('fvalloc').filter(a => a.alloc === 'pool').length); if(hist !== 2) throw new Error('history ' + hist);
  });
  await step('assigned vehicles: the MD gets the Land Cruiser with a driver', async () => {
    await F.click('[data-seg=va][data-k=asg]'); await F.waitForTimeout(200); await F.click('#vaAsgNew'); await F.waitForTimeout(200);
    await F.selectOption('#rfF_0', ids.v3); await F.fill('#rfF_2', 'Mr. Bello'); await F.fill('#rfF_3', 'Managing Director'); await F.selectOption('#rfF_4', ids.d); await F.click('#rfMs'); await F.waitForTimeout(300);
    const t = await view(); if(!/ABC 303 CC[\s\S]*Mr\. Bello · Managing Director · driver Musa Driver/.test(t)) throw new Error(t.slice(0, 300));
    const offered = await F.evaluate(id => RF.Store.get('truck', id), ids.v3); if(offered.alloc !== 'assigned' || offered.pool || offered.driverId !== ids.d) throw new Error(JSON.stringify(offered));
    const p = await F.evaluate(() => RF.allocOf && RF.Store.list('truck').filter(t => RF.allocOf(t) === 'pool').map(t => t.plate).join()); if(/ABC/.test(p)) throw new Error('assigned in pool');
    await F.evaluate(() => window.showTab('fvehicles')); await F.waitForTimeout(300); if(!/Assigned to Mr\. Bello/.test(await F.textContent('#view-fvehicles'))) throw new Error('vehicle card does not show the assignment');
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(200);
  });
  await step('in-app request for an entitled staff member waits for their line manager', async () => {
    await F.click('[data-seg=va][data-k=req]'); await F.waitForTimeout(200); await F.click('#bkNew'); await F.waitForTimeout(200);
    const tid = await F.evaluate(() => RF.Store.list('fstaff').find(s => s.name === 'Tayo Adeyemi').id); await F.selectOption('#rfF_0', tid);
    const opts = await F.$$eval('#rfF_5 option', x => x.map(o => o.textContent).join('|')); if(/ABC 303/.test(opts)) throw new Error('assigned vehicle offered: ' + opts);
    await F.fill('#rfF_8', 'Client visit'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const b = await F.evaluate(() => RF.Store.list('fbook')[0]); if(b.status !== 'line' || b.lineMgr !== 'Ngozi Okafor' || b.requester !== 'Tayo Adeyemi') throw new Error(JSON.stringify(b));
    const t = await view(); if(!/Waiting for line manager \(1\)[\s\S]*Tayo Adeyemi/.test(t) || !/Waiting for approval \(0\)/.test(t)) throw new Error(t.slice(0, 400));
    if((t.match(/Tayo Adeyemi/g) || []).length !== 1) throw new Error('listed twice: ' + t.slice(0, 500));
    await F.click('[data-bk="' + b.id + '"]'); await F.waitForTimeout(200);
    const m = await F.textContent('#rfModal'); if(!/Waiting for Ngozi Okafor to approve/.test(m) || /Approve/.test(await F.$$eval('#rfModal button', x => x.map(e => e.textContent).join()))) throw new Error('fleet manager could approve before the line manager: ' + m.slice(0, 200));
    await closeM();
  });

  // ---------- the request page, against the test database ----------
  const H = t => crypto.createHash('sha256').update(t).digest('hex'), tkS = 'S'.repeat(30) + 'staff01', tkM = 'M'.repeat(30) + 'mgr0001', tkA = 'A'.repeat(30) + 'appr001';
  mock.records.set('st_mgr', {id:'st_mgr', kind:'fstaff', data:{name:'Ngozi Okafor', dept:'Sales', phone:'08030000001', tokenHash:H(tkM)}, deleted:false, rev:1});
  mock.records.set('st_staff', {id:'st_staff', kind:'fstaff', data:{name:'Tayo Adeyemi', dept:'Sales', phone:'08030000002', lineMgrId:'st_mgr', tokenHash:H(tkS)}, deleted:false, rev:1});
  mock.records.set('st_appr', {id:'st_appr', kind:'fstaff', data:{name:'Finance Director', canRequest:false, tokenHash:H(tkA)}, deleted:false, rev:1});
  const page = async (tok, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'No budget this week' : undefined));
    await p.goto('http://localhost:8080/fleet/request.html#u=' + encodeURIComponent(DB) + '&k=x&t=' + tok); await p.waitForTimeout(700);
    await p.evaluate(() => { window.__wa = []; window.open = u => { window.__wa.push(u); return null; }; }); return p; };
  let S, M;
  await step('request page: a wrong link shows a clear message', async () => {
    const p = await page('nope-nope-nope-nope-nope-nope', 'BAD'); const t = await p.textContent('#msg'); if(!/not valid/.test(t)) throw new Error(t); if(await p.isVisible('#reqCard')) throw new Error('form shown'); await p.close();
    const q = await ctx.newPage(); await q.goto('http://localhost:8080/fleet/request.html#t=x'); await q.waitForTimeout(300); if(!/incomplete/.test(await q.textContent('#msg'))) throw new Error('incomplete link not caught'); await q.close();
  });
  await step('request page: staff sees name, company and who approves', async () => {
    S = await page(tkS, 'STAFF'); const w = await S.textContent('#who'); if(!/Tayo Adeyemi · Sales/.test(w)) throw new Error(w);
    if(!/Ngozi Okafor, approves first/.test(await S.textContent('#flow'))) throw new Error(await S.textContent('#flow'));
  });
  await step('request page: refuses a request ending before it starts', async () => {
    await S.evaluate(() => { const f = document.getElementById('from'); document.getElementById('to').value = f.value; }); await S.fill('#purpose', 'Bank visit'); await S.click('#send'); await S.waitForTimeout(300);
    if(!/end must be after/.test(await S.textContent('#msg'))) throw new Error(await S.textContent('#msg'));
  });
  await step('request page: staff sends a request; it waits for the line manager', async () => {
    await S.evaluate(() => { const d = new Date(Date.now() + 2 * 864e5); d.setHours(9, 0, 0, 0); const z = x => new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      document.getElementById('from').value = z(d); document.getElementById('to').value = z(new Date(d.getTime() + 8 * 36e5)); });
    await S.fill('#dest', 'Ikeja'); await S.fill('#pax', '2'); await S.fill('#purpose', 'Client visit at Ikeja'); await S.click('#send'); await S.waitForTimeout(500);
    if(!/Ngozi Okafor \(your line manager\) approves first/.test(await S.textContent('#msg'))) throw new Error(await S.textContent('#msg'));
    const b = [...mock.records.values()].find(r => r.kind === 'fbook' && r.data.source === 'link'); if(!b || b.data.status !== 'line' || b.data.staffId !== 'st_staff') throw new Error(JSON.stringify(b && b.data));
    if(!(await S.evaluate(() => window.__wa.some(u => /wa\.me\/2348030000001/.test(u))))) throw new Error('line manager not offered on WhatsApp');
    if(!/Waiting for line manager/.test(await S.textContent('#mine'))) throw new Error(await S.textContent('#mine'));
  });
  await step('request page: tapping send twice keeps one request', async () => {
    const before = [...mock.records.values()].filter(r => r.kind === 'fbook' && r.data.staffId === 'st_staff').length;
    await S.evaluate(() => { const d = new Date(Date.now() + 2 * 864e5); d.setHours(9, 0, 0, 0); const z = x => new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      document.getElementById('from').value = z(d); document.getElementById('to').value = z(new Date(d.getTime() + 8 * 36e5)); });
    await S.fill('#purpose', 'Client visit at Ikeja'); await S.click('#send'); await S.waitForTimeout(500);
    const after = [...mock.records.values()].filter(r => r.kind === 'fbook' && r.data.staffId === 'st_staff').length;
    if(after !== before) throw new Error('duplicate created'); if(!/already sent/.test(await S.textContent('#msg'))) throw new Error(await S.textContent('#msg'));
  });
  await step('request page: an expired link says so', async () => {
    const tkX = 'X'.repeat(30) + 'expired'; mock.records.set('st_x', {id:'st_x', kind:'fstaff', data:{name:'Old', tokenHash:H(tkX), tokenExp:'2020-01-01T00:00:00Z'}, deleted:false, rev:1});
    const X = await page(tkX, 'EXP'); if(!/expired/.test(await X.textContent('#msg'))) throw new Error(await X.textContent('#msg')); await X.close();
  });
  await step('request page: an approver-only manager sees no request form and cannot approve someone else\'s staff', async () => {
    const A = await page(tkA, 'APPR'); if(await A.isVisible('#reqCard')) throw new Error('approver-only can request');
    if((await A.textContent('#approve')).trim()) throw new Error('sees another manager\'s approvals'); await A.close();
  });
  await step('request page: the line manager approves; it moves to the fleet manager', async () => {
    M = await page(tkM, 'MGR'); const t = await M.textContent('#approve'); if(!/WAITING FOR YOUR APPROVAL \(1\)[\s\S]*Tayo Adeyemi[\s\S]*Client visit at Ikeja/.test(t)) throw new Error(t);
    await M.click('[data-ok]'); await M.waitForTimeout(500);
    const b = [...mock.records.values()].find(r => r.kind === 'fbook' && r.data.source === 'link'); if(b.data.status !== 'requested' || b.data.lineBy !== 'Ngozi Okafor') throw new Error(JSON.stringify(b.data));
    if((await M.textContent('#approve')).trim()) throw new Error('still listed');
  });
  await step('fleet app: the fleet manager sees the line approval, allocates a pool vehicle and driver', async () => {
    const b = [...mock.records.values()].find(r => r.kind === 'fbook' && r.data.source === 'link');
    // (normally by sync) the link records reach the app
    await F.evaluate(([id, d]) => { RF.Store.put('fstaff', {id:'st_staff', name:'Tayo Adeyemi', dept:'Sales', phone:'08030000002', lineMgrId:'st_mgr'}); RF.Store.put('fbook', Object.assign({id}, d)); }, [b.id, b.data]); await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(300);
    if(!/Waiting for approval \(1\)/.test(await view())) throw new Error((await view()).slice(0, 300));
    await F.evaluate(id => RF.editBooking(id), b.id); await F.waitForTimeout(200);
    const m = await F.textContent('#rfModal'); if(!/Line manager Ngozi Okafor approved/.test(m) || !/personal request link/.test(m)) throw new Error(m.slice(0, 300));
    const opts = await F.$$eval('#bkV option', x => x.map(o => o.textContent).join('|')); if(/ABC 303/.test(opts) || !/KJA 101 AA/.test(opts)) throw new Error('vehicle choice ' + opts);
    await F.selectOption('#bkV', ids.v1); await F.click('#bkApp'); await F.waitForTimeout(300);
    const after = await F.evaluate(id => RF.Store.get('fbook', id), b.id); if(after.status !== 'approved' || after.vehicleId !== ids.v1) throw new Error(JSON.stringify(after));
    await F.evaluate(id => RF.editBooking(id), b.id); await F.waitForTimeout(200); await F.click('#vaTell'); await F.waitForTimeout(100);
    const wa = await F.evaluate(() => decodeURIComponent(window.__opened.pop() || '')); if(!/2348030000002/.test(wa) || !/approved: KJA 101 AA/.test(wa)) throw new Error(wa);
    await closeM();
    // the decision reaches the database (normally by sync)
    mock.records.set(b.id, Object.assign({}, b, {data:Object.assign({}, b.data, {status:'approved', vehicleId:ids.v1, driverId:ids.d}), rev:b.rev + 1}));
    mock.records.set(ids.v1, {id:ids.v1, kind:'truck', data:{plate:'KJA 101 AA', model:'Toyota Corolla'}, deleted:false, rev:1});
    mock.records.set(ids.d, {id:ids.d, kind:'fdriver', data:{name:'Musa Driver', phone:'08031112222'}, deleted:false, rev:1});
  });
  await step('request page: staff sees the vehicle and the driver with a call link', async () => {
    await S.reload(); await S.waitForTimeout(700); const t = await S.textContent('#mine');
    if(!/Approved/.test(t) || !/KJA 101 AA Toyota Corolla · driver Musa Driver \(08031112222\)/.test(t)) throw new Error(t);
    if(!(await S.$('#mine a[href="tel:08031112222"]'))) throw new Error('no call link');
  });
  await step('request page: line manager declines a second request with a reason; staff sees it', async () => {
    await S.fill('#purpose', 'Weekend trip'); await S.click('#send'); await S.waitForTimeout(500);
    await M.reload(); await M.waitForTimeout(600); await M.click('[data-no]'); await M.waitForTimeout(500);
    await S.reload(); await S.waitForTimeout(600); const t = await S.textContent('#mine'); if(!/Declined[\s\S]*No budget this week/.test(t)) throw new Error(t);
  });
  await step('request page: staff cancels a request; the line manager can no longer act on it', async () => {
    await S.fill('#purpose', 'Airport pickup'); await S.click('#send'); await S.waitForTimeout(500);
    await S.locator('#mine .row', {hasText:'Airport pickup'}).locator('[data-cancel]').click(); await S.waitForTimeout(500);
    const c = [...mock.records.values()].filter(r => r.kind === 'fbook' && r.data.status === 'cancelled').length; if(c !== 1) throw new Error('cancelled ' + c);
    await M.reload(); await M.waitForTimeout(500); if((await M.textContent('#approve')).trim()) throw new Error('cancelled request still to approve');
  });
  await step('links get a 12-month expiry; the admin can set the company time zone', async () => {
    const r = await F.evaluate(async () => { RF.Cloud.cfg = {url:'http://localhost:54321', key:'x'}; return 1; });
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(200); await F.click('[data-seg=va][data-k=staff]'); await F.waitForTimeout(200);
    if(!/Company time zone: Africa\/Lagos/.test(await view())) throw new Error('no time zone line');
    await F.click('#vaTz'); await F.waitForTimeout(200); await F.selectOption('#rfF_0', 'Europe/London'); await F.click('#rfMs'); await F.waitForTimeout(300);
    if(!/Company time zone: Europe\/London/.test(await view())) throw new Error('time zone not saved');
    await F.evaluate(() => { RF.Cloud.cfg = null; });
    const s1 = await F.evaluate(() => { const s = RF.Store.list('fstaff').find(x => x.name === 'Ngozi Okafor'); RF.Store.put('fstaff', Object.assign({}, s, {tokenHash:'abc', tokenAt:'2025-01-01T00:00:00Z'})); return 1; });
    await F.evaluate(() => RF.renderPool()); await F.waitForTimeout(200); if(!/Link expired/.test(await view())) throw new Error('old link not shown as expired');
  });
  await step('ending an assignment returns the vehicle to operations and keeps the history', async () => {
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(200); await F.click('[data-seg=va][data-k=asg]'); await F.waitForTimeout(200);
    await F.click('[data-vaasg="' + ids.v3 + '"]'); await F.waitForTimeout(200); await F.click('#rfMx'); await F.waitForTimeout(300);
    const t = await view(); if(!/No assigned vehicles/.test(t) || !/Earlier assignments[\s\S]*Mr\. Bello/.test(t)) throw new Error(t.slice(0, 400));
    const v = await F.evaluate(id => RF.Store.get('truck', id), ids.v3); if(v.alloc !== 'ops' || v.assignedTo) throw new Error(JSON.stringify(v));
  });
  // ---------- 10.6.3: company approval rules ----------
  await step('approval rules: the admin sets two levels and admin-only final approval; the staff list shows the chain', async () => {
    await F.evaluate(() => { const S0 = RF.Store, ceo = S0.put('fstaff', {name:'Chief Executive', canRequest:true, active:true}), n = S0.list('fstaff').find(x => x.name === 'Ngozi Okafor'); S0.put('fstaff', Object.assign({}, n, {lineMgrId:ceo.id})); });
    await F.evaluate(() => window.showTab('fpool')); await F.waitForTimeout(200); await F.click('[data-seg=va][data-k=staff]'); await F.waitForTimeout(200);
    if(!/Approval rules: Line manager first, for staff who have one · final approval by anyone who may approve/.test(await view())) throw new Error('default rules not shown');
    await F.click('#vaPol'); await F.waitForTimeout(200); await F.selectOption('#rfF_1', '2'); await F.selectOption('#rfF_2', 'admin'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const t = await view(); if(!/\(2 levels up\) · final approval by admins only/.test(t) || !/Tayo Adeyemi[\s\S]*Approved by: Ngozi Okafor → Chief Executive/.test(t)) throw new Error(t.slice(0, 500));
    if((await F.evaluate(() => RF.chainOf(RF.Store.list('fstaff').find(x => x.name === 'Tayo Adeyemi')).map(x => x.name).join('>'))) !== 'Ngozi Okafor>Chief Executive') throw new Error('chain');
  });
  await step('approval rules: "every request needs a line manager" blocks a request in the app for someone without one', async () => {
    await F.evaluate(() => RF.Store.saveSetting({fleetVrPolicy:{line:'always', levels:1, final:'approve'}})); await F.evaluate(() => RF.renderPool()); await F.waitForTimeout(200);
    if(!/Chief Executive[\s\S]*No line manager — cannot request \(company rule\)/.test(await view())) throw new Error((await view()).slice(0, 400));
    await F.click('[data-seg=va][data-k=req]'); await F.waitForTimeout(200); await F.click('#bkNew'); await F.waitForTimeout(200);
    const ceo = await F.evaluate(() => RF.Store.list('fstaff').find(x => x.name === 'Chief Executive').id); await F.selectOption('#rfF_0', ceo); await F.fill('#rfF_8', 'Board meeting'); await F.click('#rfMs'); await F.waitForTimeout(300);
    const tt = await F.evaluate(() => [...document.querySelectorAll('.rf-toast,#rfToast,.toast')].map(e => e.textContent).join(' | '));
    if(!/every request needs a line manager/.test(tt)) throw new Error('not blocked: ' + tt);
    if(await F.evaluate(() => RF.Store.list('fbook').some(b => b.purpose === 'Board meeting'))) throw new Error('request saved');
    await closeM(); await F.evaluate(() => RF.Store.saveSetting({fleetVrPolicy:{line:'staff', levels:1, final:'approve'}}));
  });
  await step('request page: with two levels the request goes to the line manager, then to theirs, then the fleet manager', async () => {
    const tkC = 'C'.repeat(30) + 'ceo0001'; mock.records.set('st_ceo', {id:'st_ceo', kind:'fstaff', data:{name:'Chief Executive', tokenHash:H(tkC)}, deleted:false, rev:1});
    mock.records.get('st_mgr').data.lineMgrId = 'st_ceo'; mock.fc.vrPolicy = {line:'staff', levels:2, final:'approve'};
    await S.reload(); await S.waitForTimeout(600); if(!/Ngozi Okafor, then Chief Executive \(line managers, in turn\)/.test(await S.textContent('#flow'))) throw new Error(await S.textContent('#flow'));
    await S.fill('#purpose', 'Two-level trip'); await S.click('#send'); await S.waitForTimeout(500);
    await M.reload(); await M.waitForTimeout(600); const a = M.locator('#approve .row', {hasText:'Two-level trip'});
    if(!/Step 1 of 2/.test(await a.textContent())) throw new Error(await a.textContent()); await a.locator('[data-ok]').click(); await M.waitForTimeout(500);
    if(!/now goes to Chief Executive/.test(await M.textContent('#msg'))) throw new Error(await M.textContent('#msg'));
    await S.reload(); await S.waitForTimeout(600);
    const sm = await S.locator('#mine .row', {hasText:'Two-level trip'}).textContent(); if(!/Waiting for Chief Executive/.test(sm)) throw new Error('staff does not see who it waits for: ' + sm);
    const C = await page(tkC, 'CEO'); const c = C.locator('#approve .row', {hasText:'Two-level trip'}); if(!/Step 2 of 2/.test(await c.textContent())) throw new Error(await c.textContent());
    await c.locator('[data-ok]').click(); await C.waitForTimeout(500); if(!/goes to the fleet manager/.test(await C.textContent('#msg'))) throw new Error(await C.textContent('#msg'));
    const b = [...mock.records.values()].find(r => r.kind === 'fbook' && r.data.purpose === 'Two-level trip'); if(b.data.status !== 'requested' || b.data.lineLog.length !== 2 || b.data.lineDecision !== 'approve') throw new Error(JSON.stringify(b.data));
    await C.close(); mock.fc.vrPolicy = null; mock.records.get('st_mgr').data.lineMgrId = '';
  });
  await S.screenshot({path:__dirname + '/shots/va-request.png', fullPage:true});
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
