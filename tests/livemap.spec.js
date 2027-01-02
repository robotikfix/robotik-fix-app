const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
// a plain picture stands in for the map service, so the test needs no internet
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mPM+h9vBQAFxwKDG/ofEgAAAABJRU5ErkJggg==', 'base64');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']}), errors = [], tiles = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  for(const ed of ['fleet', 'fleet-global']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block'});
    await ctx.route('https://tile.openstreetmap.org/**', r => { tiles.push(r.request().headers().referer || ''); return r.fulfill({contentType:'image/png', body:TILE}); });
    const F = await ctx.newPage(); F.on('pageerror', e => errors.push(ed + ' pageerror: ' + e.message)); F.on('console', m => { if(/Content Security Policy/.test(m.text()) && /openstreetmap|leaflet/.test(m.text())) errors.push(ed + ' policy: ' + m.text()); });
    await ctx.addInitScript(() => { try{ ['fleet:', 'fleetg:', 'fleet-global:'].forEach(p => localStorage.setItem(p + 'rf3_partner_code', 'RF-TESTFLEET')); }catch(e){} });
    await F.goto(BASE + '/' + ed + '/', {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
    await F.evaluate(() => ['rfLanding', 'flTrial'].forEach(i => { const l = document.getElementById(i); if(l) l.classList.remove('on'); }));
    const ids = await F.evaluate(() => { const S = RF.Store, t = new Date(Date.now() + 36e5).toISOString().slice(0, 10), mk = (p, lat, lon, min) => { const id = S.put('truck', {plate:p, model:'Hilux', status:'active', tracked:true, trackerImei:'35' + p.replace(/\D/g, '')}).id;
        if(lat) S.put('ftrack', {id:'trk_' + id + '_' + t, vehicleId:id, date:t, km:1000, distanceKm:20, lastAt:new Date(Date.now() - min * 6e4).toISOString(), lastLat:lat, lastLon:lon}); return id; };
      return {a:mk('KJA 111 AA', 6.4380, 3.4830, 1), b:mk('KJA 222 BB', 6.60, 3.35, 300), c:mk('KJA <img src=x onerror=window.__x=1>', 6.45, 3.55, 3), d:mk('KJA 444 DD', 0, 0, 0), t}; });
    const tab = k => F.evaluate(k => { RF.setSeg && RF.setSeg('ftracking', k); showTab('ftracking'); }, k);
    await F.evaluate(() => RF.Store.saveSetting({tracking:{on:true, level:'full', speedLimit:100, retentionDays:90, tz:'Africa/Lagos', consentAt:new Date().toISOString()}}));
    await step(ed + ': without the licence the map stays closed and gives no alerts', async () => {
      await tab('map'); await F.waitForTimeout(300); const t = await F.textContent('#view-ftracking'); if(!/paid add-on/.test(t) || await F.$('#geoMapBox')) throw new Error(t.slice(0, 200)); });
    await F.evaluate(async () => { const b = x => btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), kp = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify']), pub = await crypto.subtle.exportKey('jwk', kp.publicKey),
        body = b(new TextEncoder().encode(JSON.stringify({v:1, code:'RF-TESTFLEET', org:'T', features:{tracking_map:{plan:'Pro', until:'2099-01-01'}}}))), sig = b(await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, kp.privateKey, new TextEncoder().encode(body)));
      await RF._licSet('RLC1.' + body + '.' + sig, {kty:pub.kty, crv:pub.crv, x:pub.x, y:pub.y}); });
    await step(ed + ': live map shows every vehicle with a position; names cannot inject code', async () => {
      await tab('map'); await F.waitForSelector('.leaflet-marker-icon', {timeout:8000}); await F.waitForTimeout(600); const n = await F.$$eval('.leaflet-marker-icon', e => e.length), t = await F.textContent('#view-ftracking');
      if(n !== 3) throw new Error('markers ' + n); if(!/No position yet: KJA 444/.test(t)) throw new Error(t.slice(0, 300)); if(await F.evaluate(() => window.__x)) throw new Error('script ran from a plate number'); if(!tiles.length) throw new Error('no map pictures asked for'); });
    await step(ed + ': the map service gets the site address only, never the page', async () => { const bad = tiles.filter(r => r !== BASE + '/'); if(bad.length) throw new Error(JSON.stringify(bad[0])); });
    await step(ed + ': a new position moves the marker without rebuilding the map', async () => {
      await F.evaluate(() => { document.getElementById('geoMapBox').__same = 1; }); await F.evaluate(i => { const S = RF.Store, x = S.get('ftrack', 'trk_' + i.a + '_' + i.t); S.put('ftrack', Object.assign({}, x, {lastLat:6.445, lastLon:3.49, lastAt:new Date().toISOString()})); }, ids); await F.waitForTimeout(400);
      if(!await F.evaluate(() => document.getElementById('geoMapBox').__same)) throw new Error('map rebuilt'); await F.click('[data-geo="' + ids.a + '"]'); await F.waitForTimeout(400); if(!/Moving/.test(await F.textContent('#geoCard'))) throw new Error(await F.textContent('#geoCard')); });
    if(ed === 'fleet'){ await F.screenshot({path:__dirname + '/shots/livemap.png'}); }
    await step(ed + ': tap the map, name the place, zone saved; wrong sizes refused', async () => {
      await tab('zones'); await F.waitForSelector('#geoZoneMap .leaflet-pane', {state:'attached'}); await F.waitForTimeout(500); await F.click('#geoZoneMap', {position:{x:100, y:120}}); await F.waitForSelector('#rfF_0'); const lat = await F.inputValue('#rfF_3'); if(!(+lat > 6 && +lat < 7)) throw new Error('lat ' + lat);
      await F.fill('#rfF_0', 'Ikate yard'); await F.fill('#rfF_2', '5'); await F.click('#rfMs'); await F.waitForTimeout(200); if(await F.evaluate(() => RF.geoCfg().zones.length)) throw new Error('5 m accepted');
      await F.fill('#rfF_2', '200'); await F.fill('#rfF_3', '6.445'); await F.fill('#rfF_4', '3.49'); await F.click('#rfMs'); await F.waitForTimeout(400); const z = await F.evaluate(() => RF.geoCfg().zones); if(z.length !== 1 || z[0].radius !== 200 || z[0].kind !== 'yard') throw new Error(JSON.stringify(z));
      await F.waitForTimeout(400); if(!/1 vehicle\(s\) last seen here/.test(await F.textContent('#view-ftracking'))) throw new Error('count'); });
    if(ed === 'fleet') await F.screenshot({path:__dirname + '/shots/livemap-zones.png', fullPage:true});
    await step(ed + ': no-go and after-hours alerts; saving GPS settings keeps the zones', async () => {
      const r = await F.evaluate(() => { const now = new Date(), f = d => d.toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit', timeZone:'Africa/Lagos'}), z = RF.geoCfg().zones.concat([{id:'n', name:'Creek road', kind:'nogo', lat:6.45, lon:3.55, radius:300}]);
        RF.geoSave({zones:z, after:true, from:f(new Date(+now + 2 * 36e5)), to:f(new Date(+now - 2 * 36e5))}); const a = RF.fleetAlerts().map(x => x.text).join('|'); RF.geoSave({after:false}); const b = RF.fleetAlerts().map(x => x.text).join('|'); return [a, b]; });
      if(!/no-go area “Creek road”/.test(r[0]) || !/outside the yard after hours/.test(r[0]) || /KJA 111.{0,20}outside the yard/.test(r[0]) || /KJA 222.{0,20}outside/.test(r[0]) || /after hours/.test(r[1])) throw new Error(JSON.stringify(r).slice(0, 500));
      await F.evaluate(() => showTab('sync')); await F.waitForTimeout(400); await F.click('#trkSave'); await F.waitForTimeout(200); if(await F.evaluate(() => RF.geoCfg().zones.length) !== 2) throw new Error('zones lost'); });
    await step(ed + ': a parked vehicle with a wandering signal is not “in and out”', async () => {
      const e = await F.evaluate(() => { const z = [{id:'y', name:'Y', lat:6.445, lon:3.49, radius:200}], p = (m, i) => ({lat:6.445 + m / 111195, lon:3.49, at:new Date(Date.UTC(2027, 0, 1, 8, i)).toISOString()}); return RF.geoEvents([0, 190, 215, 195, 220, 600, 900, 215, 190].map(p), z).map(x => x.type).join(); }); if(e !== 'start,leave,enter') throw new Error(e); });
    await step(ed + ': replay draws the trip, gaps stay open, zones visited are listed', async () => {
      await F.evaluate(i => { const z = RF.geoCfg().zones[0]; RF.Cloud.cfg = Object.assign({}, RF.Cloud.cfg, {fleetCloud:true}); RF.Cloud.rest = async (m, p) => /fc_track_trail/.test(p) ? Array.from({length:60}, (_, k) => ({lat:z.lat + k * .0008, lon:z.lon + Math.sin(k / 8) * .01, speed:30 + k % 20, at:new Date(Date.UTC(2027, 0, 1, 8, k > 30 ? k + 40 : k)).toISOString()})) : []; return RF.geoReplay(i.a, '2027-01-01'); }, ids);
      await F.waitForSelector('#geoRepMap path.leaflet-interactive'); const t = await F.textContent('#rfModal'); if(!/Started in Ikate yard/.test(t) || !/Left Ikate yard/.test(t)) throw new Error(t.slice(0, 300));
      const a = await F.textContent('#geoNow'); await F.click('#geoPlay'); await F.waitForTimeout(700); const b = await F.textContent('#geoNow'); if(a === b) throw new Error('did not play'); });
    if(ed === 'fleet') await F.screenshot({path:__dirname + '/shots/livemap-replay.png'});
    await step(ed + ': closing replay and leaving the tab cleans up; other tabs still work', async () => { await F.click('#geoX'); await tab('today'); await F.waitForTimeout(300); const t = await F.textContent('#view-ftracking'); if(!/Live map/.test(t) || !/Distance today/.test(t)) throw new Error(t.slice(0, 200)); await tab('map'); await F.waitForSelector('.leaflet-marker-icon'); });
    await ctx.close();
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
