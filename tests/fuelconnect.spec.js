require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const watch = p => { p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); }); };
  // a published partner list served to the fleet app
  await ctx.route('**/fuelconnect/partners.json*', r => r.fulfill({contentType:'application/json', body:JSON.stringify({updated:'2026-12-04', partners:[{id:'fcp_demo', name:'Demo Energy', card:'FleetPlus', status:'live', offer:'₦8/L off for Robotik fleets', discountPerL:8, prepaid:true, postpaid:true, feed:'api'}]})}));
  const F = await ctx.newPage(); watch(F);
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await F.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}, open(){}}, focus(){}}; }; window.confirm = () => true; window.prompt = () => 'receipt seen'; RF.Store.saveSetting({pmAuto:{on:false}, fcHours:{on:true, from:'06:00', to:'20:00'}}); });
  const ids = await F.evaluate(() => { const S = RF.Store; const d = S.put('fdriver', {name:'Musa Ade', licExp:'2030-01-01'});
    const a = S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Hilux', status:'active', fuelType:'Diesel (AGO)', tankL:80, addedKm:10000, addedDate:'2026-01-01', fuelCard:'7001234500001111', driverId:d.id});
    const b = S.put('truck', {plate:'LND 222 BB', fleetNo:'C-2', model:'Corolla', status:'active', fuelType:'Petrol (PMS)', tankL:50, addedKm:20000, addedDate:'2026-01-01', fuelCard:'7001234500002222'});
    S.put('fdown', {vehicleId:b.id, from:'2026-11-20T08:00', cat:'Repair', status:'workshop'});
    S.put('ffuel', {vehicleId:a.id, driverId:d.id, date:'2026-11-03', time:'09:00', litres:60, cost:72000, km:11000, full:true});
    return {a:a.id, b:b.id, d:d.id}; });
  const csv = ['Transaction Date,Time,Card Number,Registration,Product,Quantity (L),Amount (NGN),Station,Odometer,Reference',
    '03/11/2026,09:10,700123******1111,KJA 111 AA,AGO,60,72000,Lekki 1,11000,T1',
    '10/11/2026,23:40,700123******1111,KJA 111 AA,AGO,95,114000,Ajah,11500,T2',
    '12/11/2026,10:00,700123******1111,KJA 111 AA,PMS,30,30000,Ajah,11900,T3',
    '12/11/2026,15:00,700123******1111,KJA 111 AA,AGO,20,24000,Ajah,12000,T4',
    '25/11/2026,11:00,700123******2222,LND 222 BB,PMS,40,40000,Ikeja,21000,T5',
    '26/11/2026,12:00,700123******2222,LND 222 BB,PMS,30,36000,Ikeja,20500,T6',
    ...Array.from({length:4}, (_, i) => `0${i + 1}/11/2026,08:00,700123******2222,LND 222 BB,PMS,30,${30 * 1000},Ikeja,${20000 + i * 10},X${i}`)].join('\n');
  fs.writeFileSync('/tmp/card.csv', csv);
  await step('card statement import keeps the time and product', async () => {
    await F.evaluate(() => RF.cardImport()); await F.waitForTimeout(300); await F.setInputFiles('#ciFile', '/tmp/card.csv'); await F.waitForTimeout(500); await F.click('#ciGo'); await F.waitForTimeout(500);
    const r = await F.evaluate(() => RF.Store.list('ffuel').filter(x => x.cardRef).map(x => [x.cardRef, x.cardTime, x.cardProduct]));
    if(r.length !== 10 || !r.some(x => x[0] === 'R:T2' && x[1] === '23:40' && x[2] === 'AGO')) throw new Error(JSON.stringify(r).slice(0, 300));
  });
  await step('Fuel Connect tab: flags tank, product, off road, two fills, odometer back, hours, price', async () => {
    await F.evaluate(() => window.showTab('ffuel')); await F.waitForTimeout(300); await F.click('[data-seg="ffuel"][data-k="connect"]'); await F.waitForTimeout(500); await F.click('[data-fcper="lastmonth"]'); await F.waitForTimeout(800);
    const t = await F.textContent('#view-ffuel');
    const need = ['ROBOTIK FUEL CONNECT', 'More than the tank', 'Wrong product', 'Vehicle was off road', 'Two or more card fills that day', 'Odometer at the pump went back', 'Outside permitted hours', 'Price above your average', 'Demo Energy'];
    const miss = need.filter(s => !t.includes(s)); if(miss.length) throw new Error('missing ' + miss.join(', '));
  });
  await step('a checked transaction moves down with the note', async () => {
    const id = await F.evaluate(() => RF.Store.list('ffuel').find(x => x.cardRef === 'R:T2').id);
    await F.click(`[data-fcok="${id}"]`); await F.waitForTimeout(500);
    const ok = await F.evaluate(id => RF.Store.get('ffuel', id).fcOk, id); if(!ok || ok.note !== 'receipt seen') throw new Error(JSON.stringify(ok));
    if(!(await F.textContent('#view-ffuel')).includes('Checked by')) throw new Error('no checked line');
  });
  await step('a live-feed transaction is joined to the driver entry', async () => {
    const r = await F.evaluate(i => { const S = RF.Store; const drv = S.put('ffuel', {vehicleId:i.a, driverId:i.d, date:'2026-11-28', time:'10:00', litres:50, cost:60000, km:12500, full:true});
      S.put('ffuel', {vehicleId:i.a, date:'2026-11-28', litres:50, cost:60000, source:'card', cardRef:'API:9', cardDate:'2026-11-28', cardLitres:50, cardAmount:60000, cardStation:'Lekki 2'});
      const n = RF.fcLinkFeed(); const d2 = S.get('ffuel', drv.id); return [n, d2.cardRef, S.list('ffuel').filter(x => x.cardRef === 'API:9').length]; }, ids);
    if(r[0] !== 1 || r[1] !== 'API:9' || r[2] !== 1) throw new Error(JSON.stringify(r));
  });
  await step('request a card: consent needed, then saved and sent to Robotik on WhatsApp', async () => {
    await F.click('[data-fcreq="fcp_demo"]'); await F.waitForTimeout(300);
    const v = await F.evaluate(() => [...document.querySelectorAll('#rfModal input,#rfModal select')].map(e => e.value).join('|')); if(!/fcp_demo/.test(v)) throw new Error(v);
    await F.fill('#rfF_1', 'Acme Logistics Ltd'); await F.fill('#rfF_2', 'Ada Obi'); await F.fill('#rfF_3', '08030000000');
    await F.click('#rfMs'); await F.waitForTimeout(300); if(await F.evaluate(() => RF.Store.list('fcreq').length)) throw new Error('saved without consent');
    await F.check('#rfF_13'); await F.click('#rfMs'); await F.waitForTimeout(500);
    const r = await F.evaluate(() => [RF.Store.list('fcreq')[0], window.__opened.pop()]);
    if(!r[0] || r[0].status !== 'requested' || !r[0].shared || r[0].vehicles !== 2 || !/wa\.me\/2348032516258/.test(r[1]) || !decodeURIComponent(r[1]).includes('Demo Energy FleetPlus')) throw new Error(JSON.stringify(r).slice(0, 400));
    fs.writeFileSync('/tmp/fcwa.txt', decodeURIComponent(r[1].split('text=')[1]));
    if(!(await F.textContent('#view-ffuel')).includes('Your requests')) throw new Error('no request list');
  });
  await step('drivers do not see Fuel Connect', async () => {
    const has = await F.evaluate(() => { const orig = window.RF.can; return null; }); // role check is in the segment builder (can('cashier'))
    const root = require('path').resolve(__dirname, '..'), page = fs.readFileSync(root + '/fleet/index.html', 'utf8'), src = fs.readFileSync(root + '/fleet/' + page.match(/src="([^"]*app\/rf-ops\.[0-9a-f]+\.js)"/)[1], 'utf8'); if(!/concat\(mgr \? \[\['connect'/.test(src)) throw new Error('manager gate missing');
  });
  await F.screenshot({path:'/tmp/fc_fleet.png', fullPage:false});

  // ---------- Robotik Fix HQ ----------
  const H = await (await browser.newContext({viewport:{width:900, height:1200}, acceptDownloads:true})).newPage(); watch(H);
  await H.goto('http://localhost:8080/index.html'); await H.waitForTimeout(1400);
  await H.evaluate(() => { window.confirm = () => true; }); const hc = sel => H.evaluate(s => document.querySelector(s).click(), sel);
  await step('HQ: Fuel Connect segment, partner with private commission', async () => {
    await H.evaluate(() => window.showTab('fleet')); await H.waitForTimeout(800); await hc('[data-seg="fleet"][data-k="fuelconnect"]'); await H.waitForTimeout(700);
    await hc('#fcPAdd'); await H.waitForTimeout(300);
    await H.fill('#rfF_0', 'Demo Energy'); await H.fill('#rfF_1', 'FleetPlus'); await H.selectOption('#rfF_2', 'live'); await H.fill('#rfF_4', '₦8/L off'); await H.fill('#rfF_5', '8'); await H.fill('#rfF_6', '3'); await H.fill('#rfF_10', 'Mr Partner 0800');
    await hc('#rfMs'); await H.waitForTimeout(500);
    const j = JSON.parse(await H.evaluate(() => RF.fcPublicJson())); const p = j.partners[0];
    if(!p || p.name !== 'Demo Energy' || p.discountPerL !== 8 || 'commissionPerL' in p || 'contact' in p) throw new Error(JSON.stringify(j));
    const [dl] = await Promise.all([H.waitForEvent('download'), hc('#fcPDl')]); if(dl.suggestedFilename() !== 'partners.json') throw new Error(dl.suggestedFilename());
  });
  await step('HQ: paste the WhatsApp request → lead, commission estimate', async () => {
    const wa = fs.readFileSync('/tmp/fcwa.txt', 'utf8');
    await hc('#fcLeadAdd'); await H.waitForTimeout(300); await H.fill('#fcPaste', wa); await H.dispatchEvent('#fcPaste', 'input'); await H.waitForTimeout(200);
    const co = await H.inputValue('#rfF_1'); if(co !== 'Acme Logistics Ltd') throw new Error('company ' + co);
    await H.fill('#rfF_6', '3000'); await H.selectOption('#rfF_9', 'issued'); await hc('#rfMs'); await H.waitForTimeout(500);
    const t = await H.textContent('#view-fleet'); if(!/Acme Logistics Ltd/.test(t) || !/Card issued/.test(t) || !/9,000/.test(t)) throw new Error(t.slice(0, 600));
  });
  await H.screenshot({path:'/tmp/fc_hq.png', fullPage:false});
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
