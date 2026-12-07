// v10.3 GPS tracking with a direct Traccar connection — both Fleet Manager editions, against a mocked Traccar API.
// Off: nothing changes and nothing is requested from Traccar, the map library or the map tiles.
// On: Setup takes the Traccar address + token (kept on this device only), vehicles link to Traccar devices, the live map
// and positions load, GPS trips are imported into Trips, the GPS odometer moves the vehicle's km, alerts show in the list.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
const TRACCAR = 'http://localhost:8082';   // allowed by the page's connect-src (http://localhost:*); answered by the mock below
const TOKEN = 'tok-ABC12345xyz';
const LEAF = path.join(__dirname, 'fixtures', 'leaflet-1.9.4');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

  for(const ed of ['fleet', 'fleet-global']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); localStorage.setItem('fleetg:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
    // ---- mocked outside world ----
    const hits = {traccar:[], leaflet:0, tiles:0}, mock = {odo:1500000, trips:'first', auth:0};
    const cors = {'access-control-allow-origin':'*', 'access-control-allow-headers':'authorization, accept, content-type', 'access-control-allow-methods':'GET, OPTIONS'};
    await ctx.route(TRACCAR + '/**', async route => {
      const req = route.request(), u = new URL(req.url());
      if(req.method() === 'OPTIONS') return route.fulfill({status:204, headers:cors});
      hits.traccar.push(u.pathname);
      if((req.headers()['authorization'] || '') !== 'Bearer ' + TOKEN){ mock.auth++; return route.fulfill({status:401, headers:cors, body:'Unauthorized'}); }
      const json = b => route.fulfill({status:200, headers:Object.assign({'content-type':'application/json'}, cors), body:JSON.stringify(b)});
      switch(u.pathname){
        case '/api/server': return json({version:'6.5', registration:false});
        case '/api/devices': return json([{id:1, name:'Hilux tracker', uniqueId:'350000001', status:'online', lastUpdate:new Date().toISOString()}, {id:2, name:'Spare tracker', uniqueId:'350000009', status:'offline', lastUpdate:new Date(Date.now() - 3 * 864e5).toISOString()}]);
        case '/api/positions': return json([{id:10, deviceId:1, fixTime:new Date(Date.now() - 5 * 60e3).toISOString(), latitude:6.4474, longitude:3.3903, speed:20, address:'Marina, Lagos', attributes:{ignition:true, totalDistance:mock.odo}}]);
        case '/api/geofences': return json([{id:5, name:'Apapa depot', area:'CIRCLE (6.4500 3.3600, 500)'}]);
        case '/api/reports/events': return json([{id:1, type:'deviceOverspeed', deviceId:1, eventTime:at(10, 0)}, {id:2, type:'ignitionOn', deviceId:1, eventTime:at(2, 30)}, {id:3, type:'geofenceExit', deviceId:1, geofenceId:5, eventTime:at(9, 0)}]);
        case '/api/reports/trips': return json(mock.trips === 'first'
          ? [{deviceId:1, startTime:at(2, 40), endTime:at(3, 30), distance:42000, maxSpeed:65, duration:50 * 60e3, startOdometer:1450000, endOdometer:1492000, startAddress:'Lekki', endAddress:'Apapa'}]
          : mock.trips === 'third' ? [{deviceId:1, startTime:at(14, 0), endTime:at(14, 30), distance:9000, maxSpeed:30, duration:30 * 60e3, startOdometer:1620000, endOdometer:1629000, startAddress:'Ibadan', endAddress:'Oyo road'}]
          : [{deviceId:1, startTime:at(2, 40), endTime:at(3, 30), distance:42000, maxSpeed:65, duration:50 * 60e3, startOdometer:1450000, endOdometer:1492000, startAddress:'Lekki', endAddress:'Apapa'},
             {deviceId:1, startTime:at(11, 0), endTime:at(13, 0), distance:120000, maxSpeed:40, duration:120 * 60e3, startOdometer:1500000, endOdometer:1620000, startAddress:'Apapa', endAddress:'Ibadan'}]);
        case '/api/reports/route': return json([{deviceId:1, fixTime:at(11, 0), latitude:6.45, longitude:3.36, speed:0}, {deviceId:1, fixTime:at(11, 30), latitude:6.6, longitude:3.5, speed:40}, {deviceId:1, fixTime:at(13, 0), latitude:7.38, longitude:3.94, speed:0}]);
      }
      return route.fulfill({status:404, headers:cors, body:'not found'});
    });
    await ctx.route('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/**', route => { hits.leaflet++; const f = route.request().url().split('/').pop();
      return route.fulfill({status:200, headers:{'content-type':f.endsWith('.css') ? 'text/css' : 'application/javascript', 'access-control-allow-origin':'*'}, body:fs.readFileSync(path.join(LEAF, f))}); });
    await ctx.route('https://tile.openstreetmap.org/**', route => { hits.tiles++; return route.fulfill({status:200, headers:{'content-type':'image/png'}, body:PNG}); });

    const F = await ctx.newPage(); F.on('pageerror', e => errors.push(ed + ' pageerror: ' + e.message));
    await F.goto(BASE + '/' + ed + '/', {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
    await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
    const ids = await F.evaluate(() => { const S = RF.Store; return {a:S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Hilux', status:'active', km:52000, kmDate:'2026-12-01'}).id, b:S.put('truck', {plate:'KJA 222 BB', fleetNo:'T-2', model:'Hiace', status:'active', km:8000}).id}; });
    const close = () => F.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });

    await step(ed + ': tracking off — no Tracking tab, no tracking alerts, nothing requested from Traccar, map library or tiles', async () => {
      await F.evaluate(() => showTab('home')); await F.waitForTimeout(500); await F.evaluate(() => showTab('sync')); await F.waitForTimeout(3000);
      const r = await F.evaluate(() => [RF.trkOn(), RF.trkDirect(), document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide'), RF.fleetAlerts().filter(a => /📡|🌙|🗺/.test(a.icon)).length, !!window.L, !!document.querySelector('script[src*="leaflet"]'), RF.curKm(RF.Store.list('truck')[0].id)]);
      if(r[0] || r[1] || !r[2] || r[3] || r[4] || r[5]) throw new Error(JSON.stringify(r));
      if(hits.traccar.length || hits.leaflet || hits.tiles) throw new Error(JSON.stringify(hits));
      // the Setup card shows the connection choice, with the Traccar fields hidden until "Our Traccar server" is chosen
      if(!(await F.isVisible('#trkSrc')) || await F.isVisible('#trkAddr')) throw new Error('setup card');
    });
    await step(ed + ': an address the security policy would block is refused before any request', async () => {
      await F.check('#trkOn'); await F.check('#trkOk'); await F.selectOption('#trkSrc', 'direct'); await F.selectOption('#trkLvl', 'full');
      await F.fill('#trkAddr', 'https://gps.example.com'); await F.fill('#trkTok', TOKEN); await F.click('#trkTest'); await F.waitForTimeout(300);
      const st = await F.textContent('#trkStat'); if(!/security policy does not allow https:\/\/gps\.example\.com/.test(st)) throw new Error(st);
      await F.fill('#trkAddr', 'http://gps.example.com'); await F.click('#trkTest'); await F.waitForTimeout(200);
      const st2 = await F.textContent('#trkStat'); if(!/https/.test(st2)) throw new Error(st2);
      if(hits.traccar.length) throw new Error('requested ' + hits.traccar.join(','));
    });
    await step(ed + ': wrong token is refused; right token connects (Test connection)', async () => {
      await F.fill('#trkAddr', TRACCAR + '/api/'); await F.fill('#trkTok', 'tok-WRONG000'); await F.click('#trkTest'); await F.waitForTimeout(600);
      const bad = await F.textContent('#trkStat'); if(!/refused the sign-in/.test(bad)) throw new Error(bad);
      await F.fill('#trkTok', TOKEN); await F.click('#trkTest'); await F.waitForTimeout(600);
      const ok = await F.textContent('#trkStat'); if(!/Connected \(Traccar 6\.5\) — 2 device/.test(ok)) throw new Error(ok);
    });
    await step(ed + ': saved — address in settings, token on this device only (not in settings, backup or records)', async () => {
      await F.click('#trkSave'); await F.waitForTimeout(1500);
      const r = await F.evaluate(tok => { const set = JSON.stringify(RF.Store.setting()), bk = JSON.stringify(RF.backupData());
        const keys = Object.keys(localStorage).filter(k => /rf3_traccar_cred_/.test(k));
        return [RF.trkDirect(), RF.trkCfg().traccarUrl, set.includes(tok), bk.includes(tok), keys, document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide')]; }, TOKEN);
      if(!r[0] || r[1] !== TRACCAR || r[2] || r[3] || r[5]) throw new Error(JSON.stringify(r));
      const pre = ed === 'fleet' ? 'fleet:' : 'fleetg:'; if(r[4].length !== 1 || r[4][0] !== pre + 'rf3_traccar_cred_p_RF-TESTFLEET') throw new Error('stored under ' + r[4]);
      if(!hits.traccar.includes('/api/devices') || !hits.traccar.includes('/api/positions')) throw new Error(JSON.stringify(hits.traccar));
    });
    await step(ed + ': Trackers lists unlinked Traccar devices; linking one to a vehicle', async () => {
      await F.evaluate(() => { RF.setSeg('ftracking', 'trackers'); showTab('ftracking'); }); await F.waitForTimeout(500);
      const t = await F.textContent('#view-ftracking'); if(!/Hilux tracker/.test(t) || !/Spare tracker/.test(t)) throw new Error(t.slice(0, 400));
      await F.click('[data-trklink="1"]'); await F.waitForTimeout(300);
      await F.selectOption('#rfF_0', ids.a); await F.fill('#rfF_1', '52000'); await F.click('#rfMs'); await F.waitForTimeout(400); await close();
      await F.evaluate(() => RF.trkRefresh({trips:true})); await F.waitForTimeout(800);
      const r = await F.evaluate(a => { const t = RF.Store.get('truck', a); return [t.tracked, t.trackerImei, t.trkBase, t.trkBaseKm]; }, ids.a);
      if(!r[0] || r[1] !== '350000001' || r[2] !== 1500000 || r[3] !== 52000) throw new Error(JSON.stringify(r));
      const t2 = await F.textContent('#view-ftracking'); if(!/Traccar: Hilux tracker \(online\)/.test(t2)) throw new Error(t2.slice(0, 400));
    });
    await step(ed + ': live map loads (Leaflet + OpenStreetMap tiles) with the vehicle and the geofence', async () => {
      await F.evaluate(() => { RF.setSeg('ftracking', 'map'); showTab('ftracking'); }); await F.waitForTimeout(2500);
      const r = await F.evaluate(() => { const el = document.getElementById('trkLive'); return [!!el && el.classList.contains('leaflet-container'), el && el.dataset.markers, document.querySelectorAll('#trkLive .leaflet-interactive').length, document.querySelectorAll('#trkLive img.leaflet-tile').length]; });
      if(!r[0] || r[1] !== '1' || r[2] < 2 || r[3] < 1) throw new Error(JSON.stringify(r));
      if(!hits.leaflet || !hits.tiles) throw new Error(JSON.stringify({leaflet:hits.leaflet, tiles:hits.tiles}));
      const t = await F.textContent('#view-ftracking'); if(!/KJA 111 AA/.test(t) || !/37 km\/h/.test(t) || !/ignition on/.test(t) || !/Marina, Lagos/.test(t)) throw new Error(t.slice(0, 500));
      await F.screenshot({path:__dirname + '/shots/traccar-map-' + ed + '.png'});
    });
    await step(ed + ': GPS trip imported into Trips once; Today and alerts (speeding, after hours, geofence)', async () => {
      const r = await F.evaluate(a => { const g = RF.Store.list('ftrip').filter(x => x.source === 'gps'); return [g.length, g[0] && g[0].vehicleId === a, g[0] && g[0].from, g[0] && g[0].to, g[0] && g[0].gpsKm, g[0] && g[0].maxSpeed, RF.fleetAlerts().map(x => x.icon + ' ' + x.text).join(' | ')]; }, ids.a);
      if(r[0] !== 1 || !r[1] || r[2] !== 'Lekki' || r[3] !== 'Apapa' || r[4] !== 42 || r[5] !== 120) throw new Error(JSON.stringify(r.slice(0, 6)));
      if(!/Speeding today/.test(r[6]) || !/after hours today/.test(r[6]) || !/KJA 111 AA 02:30/.test(r[6]) || !/left Apapa depot 09:00/.test(r[6])) throw new Error(r[6].slice(0, 500));
      if(/no GPS signal/.test(r[6])) throw new Error('signal alert while online: ' + r[6].slice(0, 300));
      await F.evaluate(() => RF.trkRefresh({trips:true})); await F.waitForTimeout(500);
      if(await F.evaluate(() => RF.Store.list('ftrip').filter(x => x.source === 'gps').length) !== 1) throw new Error('imported twice');
      await F.evaluate(() => { RF.setSeg('ftracking', 'today'); showTab('ftracking'); }); await F.waitForTimeout(400);
      const t = await F.textContent('#view-ftracking'); if(!/connected/.test(t) || !/Today 42 km/.test(t) || !/over 100/.test(t)) throw new Error(t.slice(0, 500));
    });
    await step(ed + ': GPS odometer moves the vehicle km forward (service due by km follows); trip odometer calibrated', async () => {
      mock.odo = 1620000; mock.trips = 'second';
      await F.evaluate(() => RF.trkRefresh({trips:true})); await F.waitForTimeout(800);
      const r = await F.evaluate(a => { const g = RF.Store.list('ftrip').filter(x => x.source === 'gps').sort((x, y) => String(x.startTime).localeCompare(y.startTime)).at(-1);
        return [RF.curKm(a), RF.Store.get('truck', a).km, g.startKm, g.endKm, g.to, RF.Store.list('ftrip').filter(x => x.source === 'gps').length]; }, ids.a);
      if(r[0] !== 52120 || r[1] !== 52120 || r[2] !== 52000 || r[3] !== 52120 || r[4] !== 'Ibadan' || r[5] !== 2) throw new Error(JSON.stringify(r));
    });
    await step(ed + ': another organisation on this device sees no sign-in and none of this live data', async () => {
      const r = await F.evaluate(() => { localStorage.setItem('rf3_partner_code', 'RF-OTHERFLEET');
        const x = [RF.trkCredGet(), RF.trkFresh(), RF.trkDirectAlerts().length, RF.trkLiveDay(RF.Store.list('truck').find(t => t.trackerImei === '350000001').id, new Date().toISOString().slice(0, 10)) && RF.trkLiveDay(RF.Store.list('truck').find(t => t.trackerImei === '350000001').id, new Date().toISOString().slice(0, 10)).lastAt];
        localStorage.setItem('rf3_partner_code', 'RF-TESTFLEET'); return x.concat([!!RF.trkCredGet(), RF.trkFresh()]); });
      if(r[0] !== null || r[1] || r[2] || r[3] || !r[4] || !r[5]) throw new Error(JSON.stringify(r));
    });
    await step(ed + ': GPS trips list and the day\'s route on a map', async () => {
      await F.evaluate(() => { RF.setSeg('ftracking', 'trips'); showTab('ftracking'); }); await F.waitForTimeout(400);
      const t = await F.textContent('#view-ftracking'); if(!/2 trip\(s\), 162 km/.test(t) || !/Apapa → Ibadan/.test(t) || !/after hours/.test(t)) throw new Error(t.slice(0, 500));
      const d = await F.evaluate(() => { const x = new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); });
      await F.evaluate(([a, d]) => RF.trkDirect() && RF.trkTrail(a, d), [ids.a, d]); await F.waitForTimeout(1200);
      const m = await F.evaluate(() => [!!document.querySelector('#trkRouteMap.leaflet-container'), document.getElementById('rfModal').textContent]);
      if(!m[0] || !/3 positions/.test(m[1])) throw new Error(JSON.stringify([m[0], m[1].slice(0, 200)]));
      await close();
    });
    await step(ed + ': Basic level — no map and no places on new trips', async () => {
      await F.evaluate(() => showTab('sync')); await F.waitForTimeout(500); await F.selectOption('#trkLvl', 'basic'); await F.click('#trkSave'); await F.waitForTimeout(1200);
      await F.evaluate(() => { RF.setSeg('ftracking', 'map'); showTab('ftracking'); }); await F.waitForTimeout(400);
      const r = await F.evaluate(() => [!!document.getElementById('trkLive'), !!document.querySelector('[data-seg="ftracking"][data-k="map"]'), true]);
      if(r[0] || r[1]) throw new Error(JSON.stringify(r));
      const day = await F.evaluate(() => RF.trkCredGet() && RF.trkCfg().level); if(day !== 'basic') throw new Error('level ' + day);
      mock.trips = 'third'; await F.evaluate(() => RF.trkRefresh({trips:true})); await F.waitForTimeout(800);
      const g = await F.evaluate(() => RF.Store.list('ftrip').filter(x => x.source === 'gps' && x.gpsKm === 9)[0] || null);
      if(!g || g.from || g.to || g.endKm !== 52129) throw new Error('basic trip ' + JSON.stringify(g));
      const t = await F.textContent('#view-ftracking'); if(/Last position|Marina/.test(t)) throw new Error('position shown at Basic: ' + t.slice(0, 300));
    });
    await step(ed + ': switching off removes the sign-in from this device and hides the tab', async () => {
      await F.evaluate(() => showTab('sync')); await F.waitForTimeout(500); await F.uncheck('#trkOn'); await F.click('#trkSave'); await F.waitForTimeout(600);
      const r = await F.evaluate(() => [RF.trkOn(), RF.trkDirect(), Object.keys(localStorage).filter(k => /rf3_traccar_cred_/.test(k)).length, document.getElementById('rfTab_ftracking').classList.contains('rf-prof-hide'), RF.fleetAlerts().filter(a => /🌙|🗺/.test(a.icon)).length]);
      if(r[0] || r[1] || r[2] || !r[3] || r[4]) throw new Error(JSON.stringify(r));
      const n = hits.traccar.length; await F.waitForTimeout(2000); if(hits.traccar.length !== n) throw new Error('still requesting Traccar');
    });
    await ctx.close();
  }
  await step('Traccar guide and release 10.3 pages are published', async () => {
    const ctx = await browser.newContext(), p = await ctx.newPage();
    for(const u of ['/docs/traccar-tracking.html', '/docs/release-10.3.html']){ const r = await p.request.get(BASE + u), t = await r.text(); if(r.status() !== 200 || !/Powered by Robotik Fix/.test(t)) throw new Error(u); }
    const g = await (await p.request.get(BASE + '/docs/traccar-tracking.html')).text(); for(const w of ['docker run', 'web.origin', 'Readonly', 'Token', 'Link to a vehicle', 'connect-src', 'Nigeria Data Protection Act']) if(!g.includes(w)) throw new Error('guide missing ' + w);
    for(const ed of ['fleet', 'fleet-global']){ const j = await (await p.request.get(BASE + '/' + ed + '/version.json')).json(); if(j.version !== '10.3') throw new Error(ed + ' ' + j.version);
      const sw = await (await p.request.get(BASE + '/' + ed + '/sw.js')).text(); if(!/v10-3'/.test(sw)) throw new Error(ed + ' sw'); }
    await ctx.close();
  });
  await browser.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ALL TRACCAR TESTS PASSED');
  process.exit(errors.length ? 1 : 0);
})();
