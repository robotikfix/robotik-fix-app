require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2, acceptDownloads:true});
  await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_co_partner', '0'); sessionStorage.setItem('rf_start', 'doc'); localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}, focus(){}}; }; window.askConfirm = () => Promise.resolve(true); window.confirm = () => true; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };

  /* ================= Robotik Fix: divisions ================= */
  const R = await mk('http://localhost:8080/index.html', 'RF');
  const T = await R.evaluate(() => new Date().toLocaleDateString('en-CA'));
  await R.evaluate(T => {
    const D = o => Object.assign({id:'doc_' + Math.random().toString(36).slice(2), status:'Sent', parts:[], labour:[], vat:0, discountAmt:0, paymentEntries:[], companyIdx:0, savedAt:new Date().toISOString(), date:T}, o);
    RF.Store.put('customer', {key:'dangotelogistics', name:'Dangote Logistics', tags:['Fleet']});
    setDocsLocal([
      D({type:'INVOICE', docNo:'INV-1', custName:'Mrs Bisi', parts:[{qty:4, desc:'Michelin 205/55R16 tyre', price:85000}], labour:[{qty:1, desc:'3D wheel alignment', price:15000}], grand:355000, paymentEntries:[{id:'p1', date:T, amount:355000}], status:'Paid'}),
      D({type:'INVOICE', docNo:'INV-2', custName:'Mama Tunde Motors', labour:[{qty:2, desc:'Disc resurfacing (per pair)', price:7000}], grand:14000, quick:{tpl:'brake', extra:{custType:'Garage'}}}),
      D({type:'INVOICE', docNo:'INV-3', custName:'Dangote Logistics', labour:[{qty:1, desc:'Engine service', price:50000}], grand:50000}),
      D({type:'INVOICE', docNo:'INV-4', custName:'Mr Ade', parts:[{qty:1, desc:'Alternator', price:120000}], labour:[{qty:1, desc:'Electrical diagnosis', price:20000}], grand:140000, paymentEntries:[{id:'p2', date:T, amount:40000}], status:'Part-paid'}),
      D({type:'JOB CARD', docNo:'JC-1', custName:'Mr Ade', jcComplaint:'Battery not charging'}),
      D({type:'QUOTATION', docNo:'QT-1', custName:'Okafor Garage', grand:30000, division:'partner'})
    ]);
  }, T);
  await step('automatic division from customer and work', async () => {
    const g = await R.evaluate(() => getDocsLocal().map(d => d.docNo + ':' + RF.docDivision(d)).join(','));
    if(g !== 'INV-1:wheel,INV-2:partner,INV-3:fleet,INV-4:auto,JC-1:auto,QT-1:partner') throw new Error(g);
  });
  await step('Money → Divisions: four division cards with invoiced, collected, owed', async () => {
    await R.evaluate(() => window.showTab('money')); await R.waitForTimeout(400);
    await R.click('#view-money [data-k="div"]'); await R.waitForTimeout(400);
    const t = (await R.textContent('#view-money')).replace(/\s+/g, ' ');
    if(!/FOUR DIVISIONS/.test(t) || !/Robotik Auto Care/.test(t) || !/Robotik Wheel Craft/.test(t) || !/Robotik Fleet Manager/.test(t) || !/Robotik Partner Network/.test(t)) throw new Error(t.slice(0, 300));
    const cards = await R.$$eval('.dv-card', cs => cs.map(c => c.querySelector('h3').textContent.trim() + '=' + c.querySelector('.big').textContent.trim()));
    if(!cards.some(c => /Wheel Craft=₦355,000/.test(c)) || !cards.some(c => /Auto Care=₦140,000/.test(c)) || !cards.some(c => /Fleet Manager=₦50,000/.test(c)) || !cards.some(c => /Partner Network=₦14,000/.test(c))) throw new Error(cards.join(' | '));
    const auto = await R.$eval('.dv-card[style*="2a78d6"]', c => c.textContent.replace(/\s+/g, ' ')); const a2 = auto.replace(/\s+/g, ''); if(!/Collected₦40,000/.test(a2) || !/Owedtous₦100,000/.test(a2) || !/Jobcards1/.test(a2)) throw new Error(auto);
    if(!(await R.$('.dv-bar'))) throw new Error('no chart');
  });
  await R.screenshot({path:__dirname + '/shots/div-report.png', fullPage:true});
  await step('move a record to another division', async () => {
    await R.click('.dv-card[style*="2a78d6"] [data-dvs]'); await R.waitForTimeout(300);
    const id = await R.evaluate(() => getDocsLocal().find(d => d.docNo === 'INV-4').id);
    await R.selectOption(`[data-dvch="${id}"]`, 'fleet'); await R.waitForTimeout(500);
    const d = await R.evaluate(id => getDocsLocal().find(d => d.id === id), id); if(d.division !== 'fleet' || d.divisionAuto) throw new Error(JSON.stringify([d.division, d.divisionAuto]));
    const cards = await R.$$eval('.dv-card', cs => cs.map(c => c.querySelector('.big').textContent.trim())); if(cards[2] !== '₦190,000.00') throw new Error(cards.join(','));
  });
  await step('save division on older records (admin)', async () => {
    await R.click('#dvFix'); await R.waitForTimeout(500);
    const n = await R.evaluate(() => getDocsLocal().filter(d => !d.division).length); if(n) throw new Error(n + ' left');
  });
  await step('document screen: division selector, automatic on save, printed under the company name', async () => {
    await R.evaluate(async () => { await window.newDocument(); const dt = document.getElementById('docType'); dt.value = 'INVOICE'; window.onDocTypeChange(); }); await R.waitForTimeout(500);
    if(!(await R.$('#docDivision'))) throw new Error('no selector');
    if(await R.inputValue('#docDivision') !== '') throw new Error('not reset');
    await R.fill('#custName', 'Chief Obi'); await R.evaluate(() => { const put = (w, d, q, pr) => { window.addRow(w); const rows = document.querySelectorAll('#' + w + 'Table tbody tr'), r = rows[rows.length - 1]; r.querySelector('.desc-input').value = d; r.querySelector('.qty').value = q; r.querySelector('.price').value = pr; }; put('parts', 'Bridgestone 265/65R17 tyre', 2, 120000); put('labour', 'Wheel balancing', 4, 2500); window.calcAll(); });
    await R.evaluate(() => saveRecord()); await R.waitForTimeout(600);
    const d = await R.evaluate(() => getDocsLocal().find(x => x.custName === 'Chief Obi')); if(!d || d.division !== 'wheel' || !d.divisionAuto) throw new Error(JSON.stringify(d && [d.division, d.divisionAuto]));
    const line = await R.textContent('#docDivLine'); if(!/Robotik Wheel Craft/.test(line)) throw new Error(line);
    await R.selectOption('#docDivision', 'fleet'); await R.evaluate(() => saveRecord()); await R.waitForTimeout(600);
    const d2 = await R.evaluate(() => getDocsLocal().find(x => x.custName === 'Chief Obi')); if(d2.division !== 'fleet' || d2.divisionAuto) throw new Error(JSON.stringify([d2.division, d2.divisionAuto]));
    if(!/Robotik Fleet Manager/.test(await R.textContent('#docDivLine'))) throw new Error('line not updated');
  });
  await step('opening a saved record restores its division', async () => {
    const id = await R.evaluate(() => getDocsLocal().find(x => x.docNo === 'QT-1').id);
    await R.evaluate(id => loadDoc(id), id); await R.waitForTimeout(600);
    if(await R.inputValue('#docDivision') !== 'partner') throw new Error(await R.inputValue('#docDivision'));
    if(!/Partner Network/.test(await R.textContent('#docDivLine'))) throw new Error('line');
  });
  await step('Home has a Divisions tile', async () => {
    await R.evaluate(() => window.showTab('home')); await R.waitForTimeout(500);
    if(!/Divisions/.test(await R.textContent('#view-home'))) throw new Error('no tile');
  });
  await step('phone number is 0803 251 6258 everywhere', async () => {
    const s = await R.evaluate(() => [RF.Store.setting().waNumber, document.documentElement.innerHTML.includes('7240013457')]); if(s[0] !== '2348032516258' || s[1]) throw new Error(JSON.stringify(s));
  });

  /* ================= Fleet Manager ================= */
  const F = await mk('http://localhost:8080/fleet/', 'FL');
  const ids = await F.evaluate(() => { const S = RF.Store, t = new Date().toLocaleDateString('en-CA');
    const a = S.put('fdriver', {name:'Tunde Bello', licExp:'2030-01-01', licClass:'E'}), b = S.put('fdriver', {name:'Musa Ali', licExp:'2030-01-01', licClass:'B'}), x = S.put('fdriver', {name:'Old Licence', licExp:'2020-01-01', licClass:'E'});
    const v1 = S.put('truck', {plate:'KJA 101 AA', fleetNo:'T-1', type:'Truck', status:'active', addedKm:10000, addedDate:'2026-01-01', reqClass:'E', authDrivers:[a.id], fuelCard:'7001 2345 6789 1234'});
    const v2 = S.put('truck', {plate:'KJA 202 BB', fleetNo:'C-2', type:'Car', status:'active', addedKm:50000, addedDate:'2026-01-01', cost:6000000, purchaseDate:'2017-01-01', lifeYears:5});
    return {a:a.id, b:b.id, x:x.id, v1:v1.id, v2:v2.id, t}; });
  await step('driver access rules', async () => {
    const r = await F.evaluate(i => [RF.driverAccess(i.a, i.v1).ok, RF.driverAccess(i.b, i.v1).block.length, RF.driverAccess(i.x, i.v1).block.join(';'), RF.driverAccess(i.b, i.v2).ok], ids);
    if(!r[0] || r[1] !== 2 || !/expired/.test(r[2]) || !r[3]) throw new Error(JSON.stringify(r));
  });
  await step('unauthorised driver cannot record today\'s fuel; authorised can; older records allowed', async () => {
    const r = await F.evaluate(i => { const S = RF.Store, out = [];
      try{ S.put('ffuel', {vehicleId:i.v1, driverId:i.b, date:i.t, litres:10, cost:10000}); out.push('saved'); }catch(e){ out.push('blocked'); }
      try{ S.put('ffuel', {vehicleId:i.v1, driverId:i.a, date:i.t, litres:10, cost:10000, km:10100}); out.push('saved'); }catch(e){ out.push('blocked:' + e.message); }
      try{ S.put('ffuel', {vehicleId:i.v1, driverId:i.b, date:'2026-02-01', litres:10, cost:10000}); out.push('saved'); }catch(e){ out.push('blocked'); }
      return out.join(','); }, ids);
    if(r !== 'blocked,saved,saved') throw new Error(r);
  });
  await step('warn mode lets it through; block mode back on', async () => {
    const r = await F.evaluate(i => { RF.Store.saveSetting({fleetAccess:'warn'}); const a = RF.driverAccess(i.b, i.v1); RF.Store.saveSetting({fleetAccess:'block'}); return [a.ok, a.warn.length]; }, ids);
    if(!r[0] || r[1] < 2) throw new Error(JSON.stringify(r));
  });
  await step('daily inspection shows the access problem when the driver is chosen', async () => {
    await F.evaluate(v => RF.dailyCheck(v), ids.v1); await F.waitForTimeout(300);
    await F.selectOption('#dcD', ids.b); await F.waitForTimeout(200);
    const t = await F.textContent('#dcAcc'); if(!/not authorised/.test(t) || !/class E/.test(t)) throw new Error(t);
    await F.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  });
  await step('vehicle card: who may drive + access editor', async () => {
    await F.evaluate(v => { window.showTab('fvehicles'); }, ids.v1); await F.waitForTimeout(400);
    await F.evaluate(v => { const r = document.querySelector(`[data-fo="${v}"]`); if(r) r.click(); }, ids.v1); await F.waitForTimeout(400);
    const t = await F.textContent('#view-fvehicles'); if(!/May drive: Tunde Bello/.test(t) || !/class E licence needed/.test(t)) throw new Error(t.slice(0, 400));
    await F.click(`[data-facc="${ids.v1}"]`); await F.waitForTimeout(300);
    await F.check(`[data-acd="${ids.b}"]`); await F.selectOption('#acCls', ''); await F.click('#acSave'); await F.waitForTimeout(300);
    const ok = await F.evaluate(i => RF.driverAccess(i.b, i.v1).ok, ids); if(!ok) throw new Error('not saved');
    await F.evaluate(i => RF.Store.put('truck', Object.assign({}, RF.Store.get('truck', i.v1), {authDrivers:[i.a], reqClass:'E'})), ids);
  });
  await F.screenshot({path:__dirname + '/shots/fl-access.png', fullPage:true});
  await step('critical defect escalates up the ladder until acknowledged', async () => {
    const cid = await F.evaluate(i => { RF.Store.saveSetting({defectEscalation:{levels:[{title:'Fleet supervisor', name:'Sola', phone:'08030000001', after:0}, {title:'Fleet manager', name:'Kemi', phone:'08030000002', after:2}, {title:'Managing director', name:'Mr Obi', phone:'08030000003', after:8}], fixHours:24}});
      const c = RF.Store.put('fcheck', {vehicleId:i.v1, driverId:i.a, date:i.t, at:new Date(Date.now() - 3 * 36e5).toISOString(), defects:'Brakes: pedal goes to the floor', safety:true, ok:false, km:10100}); return c.id; }, ids);
    const st = await F.evaluate(id => { const s = RF.escState(RF.Store.get('fcheck', id)); return [s.lvl, s.level.title, Math.round(s.nextIn)]; }, cid);
    if(st[0] !== 1 || st[1] !== 'Fleet manager' || st[2] !== 5) throw new Error(JSON.stringify(st));
    await F.evaluate(() => window.showTab('home')); await F.waitForTimeout(500);
    const t = (await F.textContent('#view-home')).replace(/\s+/g, ' '); if(!/Not acknowledged/.test(t) || !/escalated to Fleet manager \(Kemi\)/.test(t)) throw new Error(t.slice(0, 500));
    await F.click(`[data-esn="${cid}"]`); await F.waitForTimeout(300);
    const op = await F.evaluate(() => window.__opened.join(' ')); if(!/2348030000002|8030000002/.test(op) || !/CRITICAL%20DEFECT|CRITICAL DEFECT/.test(decodeURIComponent(op))) throw new Error(op.slice(0, 200));
    await F.click(`[data-esack="${cid}"]`); await F.waitForTimeout(300); await F.fill('#ptIn', 'Mechanic on the way'); await F.click('#ptOk'); await F.waitForTimeout(500);
    const c = await F.evaluate(id => RF.Store.get('fcheck', id), cid); if(!c.ack || c.ack.lvl !== 1 || c.ack.plan !== 'Mechanic on the way' || (c.notified || []).length !== 1) throw new Error(JSON.stringify([c.ack, c.notified]));
    if(!/Acknowledged/.test(await F.textContent('#view-home'))) throw new Error('banner not updated');
    const ov = await F.evaluate(id => { const c = RF.Store.get('fcheck', id); RF.Store.put('fcheck', Object.assign({}, c, {at:new Date(Date.now() - 30 * 36e5).toISOString()})); const s = RF.escState(RF.Store.get('fcheck', id)); return [s.overdue, s.level.title]; }, cid);
    if(!ov[0] || ov[1] !== 'Managing director') throw new Error(JSON.stringify(ov));
    await F.evaluate(id => { const c = RF.Store.get('fcheck', id); RF.Store.put('fcheck', Object.assign({}, c, {fixed:true})); }, cid);
  });
  await step('escalation contacts editor in Checks', async () => {
    await F.evaluate(() => window.showTab('fchecks')); await F.waitForTimeout(400); await F.click('#esSet'); await F.waitForTimeout(300);
    if(await F.inputValue('#esN1') !== 'Kemi') throw new Error('not loaded'); await F.fill('#esA1', '1'); await F.click('#esSave'); await F.waitForTimeout(300);
    const a = await F.evaluate(() => RF.escCfg().levels[1].after); if(a !== 1) throw new Error(a);
  });
  await step('fleet utilisation report', async () => {
    await F.evaluate(i => { const S = RF.Store, d0 = new Date(); for(let k = 0; k < 6; k++){ const d = new Date(d0 - k * 864e5).toISOString().slice(0, 10); if(d.slice(0, 7) === i.t.slice(0, 7)) S.put('ftrip', {vehicleId:i.v1, driverId:i.a, date:d, startKm:10200 + k, endKm:10200 + k}); } }, ids);
    await F.evaluate(() => { window.showTab('freports'); }); await F.waitForTimeout(300); await F.click('#view-freports [data-k="util"]'); await F.waitForTimeout(400);
    const t = (await F.textContent('#view-freports')).replace(/\s+/g, ' '); if(!/FLEET UTILISATION/.test(t) || !/Days used/.test(t) || !/Average utilisation/.test(t)) throw new Error(t.slice(0, 300));
    const rows = await F.evaluate(() => { const p = new Date().toISOString().slice(0, 8) + '01'; return RF.utilRows(p, new Date().toLocaleDateString('en-CA')).map(r => [r.v.fleetNo, r.used, r.util == null ? null : Math.round(r.util * 100)]); });
    const t1 = rows.find(r => r[0] === 'T-1'), c2 = rows.find(r => r[0] === 'C-2'); if(!t1 || t1[1] < 1 || !(t1[2] > 0) || c2[1] !== 0) throw new Error(JSON.stringify(rows));
    await F.click('#view-freports [data-k="report"]'); await F.waitForTimeout(300); if(/FLEET UTILISATION/.test(await F.textContent('#view-freports'))) throw new Error('segment did not switch back');
  });
  await F.click('#view-freports [data-k="util"]'); await F.waitForTimeout(300); await F.screenshot({path:__dirname + '/shots/fl-util.png', fullPage:true});
  await step('replacement recommendations on Cost of ownership', async () => {
    await F.evaluate(i => { const S = RF.Store, d = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
      S.put('fservice', {vehicleId:i.v2, date:d, type:'Repair', vendor:'Other garage', cost:5000000, km:51000, desc:'Engine rebuild'});
      S.put('fdown', {vehicleId:i.v2, from:new Date(Date.now() - 60 * 864e5).toISOString(), to:new Date(Date.now() - 30 * 864e5).toISOString(), cat:'Breakdown'}); }, ids);
    const p = await F.evaluate(() => RF.replacePlan().map(x => [x.t.fleetNo, x.pts, x.rec[0]])); const c2 = p.find(x => x[0] === 'C-2'); if(!c2 || c2[1] < 70 || c2[2] !== 'Replace now') throw new Error(JSON.stringify(p));
    await F.click('#view-freports [data-k="tco"]'); await F.waitForTimeout(400);
    const t = (await F.textContent('#view-freports')).replace(/\s+/g, ' '); if(!/REPLACEMENT RECOMMENDATIONS/.test(t) || !/Replace now/.test(t) || !/Replacement budget/.test(t)) throw new Error(t.slice(0, 300));
  });
  await F.screenshot({path:__dirname + '/shots/fl-replace.png', fullPage:true});
  await step('fuel-card statement import: matches drivers\' entries, adds card-only fills, skips duplicates', async () => {
    const d1 = await F.evaluate(() => new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10)), d2 = await F.evaluate(() => new Date(Date.now() - 864e5).toISOString().slice(0, 10));
    const dmy = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
    await F.evaluate(([i, d1, d2]) => { RF.Store.put('ffuel', {vehicleId:i.v1, driverId:i.a, date:d1, litres:40, cost:41000, km:10300}); RF.Store.put('ffuel', {vehicleId:i.v1, driverId:i.a, date:d2, litres:20, cost:20000, station:'Cash fill'}); }, [ids, d1, d2]);
    const csv = 'Transaction Date,Card Number,Registration,Product,Quantity (L),Amount (NGN),Station,Receipt No\n'
      + `${dmy(d1)},700123******1234,,AGO,40.0,"40,000.00",Total Lekki,R1\n${dmy(d2)},,KJA 202 BB,PMS,30,"25,500.00",Mobil Ikate,R2\n${dmy(d2)},5555666677778888,,PMS,10,"8,500",Unknown,R3\n`;
    await F.evaluate(() => window.showTab('ffuel')); await F.waitForTimeout(400); await F.click('#view-ffuel [data-k="cards"]'); await F.waitForTimeout(400);
    if(!/FUEL CARDS/.test(await F.textContent('#view-ffuel'))) throw new Error('no cards view');
    await F.click('#cdImp'); await F.waitForTimeout(300);
    await F.setInputFiles('#ciFile', {name:'statement.csv', mimeType:'text/csv', buffer:Buffer.from(csv)}); await F.waitForTimeout(500);
    const prev = await F.textContent('#ciPrev'); if(!/3 transaction\(s\) read/.test(prev) || !/2 matched/.test(prev) || !/5555666677778888/.test(prev)) throw new Error(prev.slice(0, 300));
    await F.click('#ciGo'); await F.waitForTimeout(600);
    const st = await F.evaluate(i => { const L = RF.Store.list('ffuel'); return {linked:L.filter(x => x.cardRef && x.source !== 'card').length, only:L.filter(x => x.source === 'card').length, diff:L.find(x => x.cardRef && x.source !== 'card')}; }, ids);
    if(st.linked !== 1 || st.only !== 1 || st.diff.cardAmount !== 40000 || st.diff.cost !== 41000) throw new Error(JSON.stringify(st));
    const t = (await F.textContent('#view-ffuel')).replace(/\s+/g, ' ');
    if(!/do not agree \(1\)/.test(t) || !/not logged by a driver \(1\)/.test(t) || !/not on the card statement \(1\)/.test(t)) throw new Error(t.slice(0, 600));
    await F.click('#cdImp'); await F.waitForTimeout(300); await F.setInputFiles('#ciFile', {name:'statement.csv', mimeType:'text/csv', buffer:Buffer.from(csv)}); await F.waitForTimeout(400); await F.click('#ciGo'); await F.waitForTimeout(500);
    const n = await F.evaluate(() => RF.Store.list('ffuel').filter(x => x.cardRef).length); if(n !== 2) throw new Error('duplicates imported: ' + n);
  });
  await F.screenshot({path:__dirname + '/shots/fl-cards.png', fullPage:true});
  await step('date parsing', async () => {
    const r = await F.evaluate(() => [RF.cardDate('03/12/2026', true), RF.cardDate('12/03/2026', false), RF.cardDate('3-Dec-2026', true), RF.cardDate('2026-12-03 14:22', true)].join(','));
    if(r !== '2026-12-03,2026-12-03,2026-12-03,2026-12-03') throw new Error(r);
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
