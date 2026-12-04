const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const F = await ctx.newPage(); F.on('pageerror', e => errors.push('pageerror: ' + e.message)); F.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(h){ window.__printed = h; }, close(){}, open(){}}, focus(){}}; }; window.confirm = () => true; window.prompt = () => 'refund agreed'; RF.Store.saveSetting({pmAuto:{on:false}}); });
  const hc = s => F.evaluate(x => { const e = document.querySelector(x); if(!e) throw new Error('missing ' + x); e.click(); }, s);
  const ids = await F.evaluate(() => { const S = RF.Store, T = new Date().toISOString().slice(0, 10), d = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), m0 = T.slice(0, 8) + '01';
    const a = S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Hilux', status:'active', addedKm:10000, addedDate:'2025-01-01', svcKm:10000});
    const b = S.put('truck', {plate:'LND 222 BB', fleetNo:'C-2', model:'Corolla', status:'active', addedKm:20000, addedDate:'2025-01-01'});
    const day = n => { const x = m0 > d(n) ? m0 : d(n); return x; };
    // history: 6 brake jobs over the year to set the usual price
    for(let i = 2; i <= 7; i++) S.put('fservice', {vehicleId:b.id, date:d(i * 40), type:'Brakes', vendor:'Other garage', cost:20000, km:20000 + i * 1000, desc:'pads', invoicePhotos:[{src:'data:image/png;base64,AA'}]});
    S.put('fservice', {vehicleId:a.id, date:day(0), type:'Repair', vendor:'Robotik Fix', ref:'RF-INV-77', cost:50000, km:15000, desc:'Brake resurfacing — Robotik Fix invoice RF-INV-77'});        // online
    S.put('fservice', {vehicleId:a.id, date:day(0), type:'Electrical', vendor:'Other garage', ref:'OG-1', cost:30000, km:15050, desc:'alternator', invoicePhotos:[{src:'data:image/png;base64,AA'}], quoteAmount:20000});   // over quote
    S.put('fservice', {vehicleId:a.id, date:day(0), type:'Electrical', vendor:'Other garage', ref:'OG-1', cost:12000, km:15080, desc:'alternator again'});   // dup ref, repeat, no invoice
    S.put('fservice', {vehicleId:b.id, date:day(0), type:'Brakes', vendor:'Other garage', ref:'OG-9', cost:90000, km:28000, desc:'discs', partsCost:50000, labourCost:20000, invoicePhotos:[{src:'data:image/png;base64,AA'}]});   // expensive, parts+labour off
    return {a:a.id, b:b.id}; });
  await step('Reports → Maintenance audit: comparison, per vehicle, workshops and every finding', async () => {
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(400); await hc('[data-seg="freports"][data-k="maudit"]'); await F.waitForTimeout(800);
    const t = await F.textContent('#view-freports');
    const need = ['MAINTENANCE COST', 'THIS MONTH COMPARED', 'Last 3 months', 'Last 12 months', 'PER VEHICLE', 'WORKSHOP OVERCHARGING', 'Invoice above the quotation', 'Invoice number used twice', 'Repeat repair', 'No invoice', 'Unusually expensive', 'Parts + labour do not add up', 'INVOICE REGISTER', '🌐 Online'];
    const miss = need.filter(x => !t.includes(x)); if(miss.length) throw new Error('missing: ' + miss.join(', '));
  });
  await step('a finding is marked reviewed with a note; print and CSV', async () => {
    const id = await F.evaluate(() => RF.Store.list('fservice').find(s => s.ref === 'OG-1' && s.cost === 30000).id);
    await hc(`[data-mao="${id}"]`); await F.waitForTimeout(400);
    const ok = await F.evaluate(id => RF.Store.get('fservice', id).auditOk, id); if(!ok || ok.note !== 'refund agreed') throw new Error(JSON.stringify(ok));
    await hc('#maPrint'); const ph = await F.evaluate(() => window.__printed || ''); if(!/Technical audit findings/.test(ph) || !/Invoice register/.test(ph)) throw new Error('print');
    const [dl] = await Promise.all([F.waitForEvent('download'), hc('#maCsv')]); if(!/maintenance_audit_/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
  });
  await step('snap a quotation, approve it, then the invoice above it is flagged and matched', async () => {
    await F.evaluate(() => window.showTab('fservice')); await F.waitForTimeout(300); await hc('[data-seg="fservice"][data-k="docs"]'); await F.waitForTimeout(500);
    await hc('#qdSnap'); await F.waitForTimeout(300);
    await F.selectOption('#sdK', 'quote'); await F.selectOption('#sdV', ids.a); await F.setInputFiles('#sdUp', __dirname + '/fixtures/square.jpg'); await F.waitForTimeout(800);
    await F.fill('#sdW', 'Ade Motors'); await F.fill('#sdR', 'Q-55'); await F.fill('#sdA', '40000'); await F.selectOption('#sdT', 'AC'); await hc('#sdSave'); await F.waitForTimeout(500);
    let q = await F.evaluate(() => RF.Store.list('fquote')[0]); if(!q || q.status !== 'pending' || !q.photos.length) throw new Error(JSON.stringify(q).slice(0, 200));
    if(!/WAITING FOR APPROVAL \(1\)/.test(await F.textContent('#view-fservice'))) throw new Error('not listed');
    await hc(`[data-qda="${q.id}"]`); await F.waitForTimeout(400); await hc(`[data-qdi="${q.id}"]`); await F.waitForTimeout(500);
    const lk = await F.inputValue('#sdLink'); if(lk !== 'q:' + q.id) throw new Error('not linked: ' + lk);
    await F.setInputFiles('#sdUp', __dirname + '/fixtures/square.jpg'); await F.waitForTimeout(800); await F.fill('#sdA', '46000'); await F.fill('#sdR', 'INV-9'); await hc('#sdSave'); await F.waitForTimeout(500);
    q = await F.evaluate(id => RF.Store.get('fquote', id), q.id); const s = await F.evaluate(() => RF.Store.list('fservice').find(x => x.ref === 'INV-9'));
    if(q.status !== 'invoiced' || !s || s.quoteId !== q.id || s.invoiceSource !== 'scanned') throw new Error(JSON.stringify([q.status, s && s.quoteId]));
    const a = await F.evaluate(() => RF.maAudit('2000-01-01', '2100-01-01').find(x => x.svc.ref === 'INV-9')); if(!a || !a.flags.some(f => f[1] === 'Invoice above the quotation')) throw new Error(JSON.stringify(a && a.flags));
  });
  await step('attach a scanned invoice to a job that had none', async () => {
    await F.evaluate(() => window.showTab('fservice')); await F.waitForTimeout(300); await hc('[data-seg="fservice"][data-k="docs"]'); await F.waitForTimeout(400);
    const id = await F.evaluate(() => RF.Store.list('fservice').find(s => s.cost === 12000).id); await hc(`[data-qdm="${id}"]`); await F.waitForTimeout(500);
    await F.setInputFiles('#sdUp', __dirname + '/fixtures/square.jpg'); await F.waitForTimeout(800); await hc('#sdSave'); await F.waitForTimeout(400);
    const s = await F.evaluate(id => RF.Store.get('fservice', id), id); if(RF_src(s) !== 'scanned') throw new Error(JSON.stringify(s).slice(0, 200));
    function RF_src(x){ return x && (x.invoicePhotos || []).length ? 'scanned' : 'none'; }
  });
  await step('service form has parts, labour, invoice and quotation photos', async () => {
    await F.evaluate(() => RF.editService()); await F.waitForTimeout(500);
    for(const s of ['#esPa', '#esLa', '#esInv', '#esQa', '#esInvIn']) if(!(await F.$(s))) throw new Error('missing ' + s);
  });
  await F.screenshot({path:'/tmp/ma.png'});
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
