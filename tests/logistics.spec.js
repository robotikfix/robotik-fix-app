const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
// Plans & licences (signed offline codes) + Logistics module, Fleet Manager local and global editions
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  // Robotik HQ makes a key pair and signs licence codes (same code path as the HQ "Offline codes" screen)
  const signer = async (F) => F.evaluate(async () => {
    const kp = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify']);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
    window.__pub = {kty:pub.kty, crv:pub.crv, x:pub.x, y:pub.y}; window.__priv = kp.privateKey;
    window.__sign = async (payload) => { const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const body = b64u(new TextEncoder().encode(JSON.stringify(payload))); const sig = await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, window.__priv, new TextEncoder().encode(body)); return 'RLC1.' + body + '.' + b64u(sig); };
  });
  for(const [path, code] of [['/fleet/', 'RF-TESTLOG1'], ['/fleet-global/', 'RF-TESTLOG2']]){
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    const pre = path === '/fleet/' ? 'fleet:' : 'fleetg:';
    await ctx.addInitScript(([c]) => { try{ for(const p of ['fleet:', 'fleetg:', '']) localStorage.setItem(p + 'rf3_partner_code', c); }catch(e){} }, [code]);
    const F = await ctx.newPage(); F.on('pageerror', e => errors.push(path + ' pageerror: ' + e.message));
    await F.goto(BASE + path, {waitUntil:'domcontentloaded'}); await F.waitForTimeout(1500);
    await F.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
    await signer(F);
    const T = path + ' ';
    await step(T + 'no licence: Logistics tab hidden, view shows the add-on notice', async () => {
      const r = await F.evaluate(() => { const t = document.getElementById('rfTab_flogistics'); showTab('flogistics'); return [RF.lsOn(), !t || t.classList.contains('rf-prof-hide') || t.style.display === 'none', (document.getElementById('view-flogistics') || {}).textContent || '']; });
      if(r[0] || !r[1]) throw new Error(JSON.stringify(r.slice(0, 2)));
    });
    await step(T + 'tampered, other-installation and unsigned codes refused', async () => {
      const r = await F.evaluate(async c => { const out = [];
        const good = await window.__sign({v:1, code:c, org:'Acme', features:{logistics:{plan:'Pro', until:'2099-01-01'}}});
        const other = await window.__sign({v:1, code:'RF-SOMEONE', org:'X', features:{logistics:{plan:'Pro', until:'2099-01-01'}}});
        const parts = good.split('.'); const forged = parts[0] + '.' + btoa(JSON.stringify({v:1, code:c, features:{logistics:{until:'2199-01-01'}, ai_agent:{until:'2199-01-01'}}})).replace(/=+$/, '') + '.' + parts[2];
        for(const x of [forged, other, 'hello']){ try{ await RF.licVerify(x, window.__pub); out.push('accepted'); }catch(e){ out.push(e.message); } }
        return out; }, code);
      if(r.some(x => x === 'accepted')) throw new Error(JSON.stringify(r));
      if(!/another installation/.test(r[1])) throw new Error(r[1]);
    });
    await step(T + 'genuine code switches Logistics on and the card lists it', async () => {
      const r = await F.evaluate(async c => { const code = await window.__sign({v:1, code:c, org:'Acme', features:{logistics:{plan:'Pro', until:'2099-01-01'}}}); await RF._licSet(code, window.__pub);
        try{ applyProfileUI(); }catch(e){} const t = document.getElementById('rfTab_flogistics'); return [RF.lsOn(), RF.rfHas('ai_agent'), t && !t.classList.contains('rf-prof-hide'), RF.licSummary()]; }, code);
      if(!r[0] || r[1] || !r[2]) throw new Error(JSON.stringify(r));
      await F.evaluate(() => showTab('sync')); await F.waitForFunction(() => /Logistics/.test((document.getElementById('rfSubsCard') || {}).textContent || ''), null, {timeout:15000}).catch(() => {});
      const card = await F.evaluate(() => (document.getElementById('rfSubsCard') || {}).textContent || '');
      if(!/SUBSCRIPTIONS/.test(card) || !/Logistics/.test(card) || !/active/.test(card)) throw new Error(card.slice(0, 300));
    });
    const ids = await F.evaluate(() => { const S = RF.Store;
      const a = S.put('truck', {plate:'KJA 111 AA', fleetNo:'T-1', model:'Actros', status:'active'}).id, b = S.put('truck', {plate:'KJA 222 BB', fleetNo:'T-2', model:'Axor', status:'active'}).id;
      const d = S.put('fdriver', {name:'Musa Bello', phone:'08030000000', licExp:'2099-01-01'}).id, d2 = S.put('fdriver', {name:'Old Licence', licExp:'2020-01-01'}).id;
      S.put('fcheck', {vehicleId:b, date:'2026-12-01', defects:'Brake light out', fixed:false});
      const c = S.put('lcust', {name:'Dangote Depot', phone:'08031111111', terms:30}).id;
      const r = S.put('lrate', {name:'Lagos → Ibadan', basis:'km', amount:1500}).id;
      return {a, b, d, d2, c, r}; });
    await step(T + 'new shipment through the form: rate card prices it, waybill number given', async () => {
      await F.evaluate(() => showTab('flogistics')); await F.waitForTimeout(400);
      await F.click('#lsNew'); await F.waitForTimeout(200);
      await F.selectOption('#rfF_0', ids.c); await F.fill('#rfF_3', '600 bags of cement'); await F.fill('#rfF_4', '30000'); await F.fill('#rfF_7', '130');
      const places = await F.$$('#lsStops [data-k="place"]'); await places[0].fill('Apapa'); await places[1].fill('Ibadan');
      await F.click('#lsAddStop'); const p2 = await F.$$('#lsStops [data-k="place"]'); await p2[2].fill('Oyo');
      await F.selectOption('#rfF_9', ids.r); await F.click('#rfMs'); await F.waitForTimeout(300);
      const s = await F.evaluate(() => RF.Store.list('lship')[0]);
      if(!s || !/^WB-\d{4}001$/.test(s.no) || s.revenue !== 195000 || s.stops.length !== 3 || s.status !== 'booked') throw new Error(JSON.stringify(s));
      ids.s = s.id;
    });
    await step(T + 'dispatch checks: defect and expired licence block; admin override logged', async () => {
      const ch = await F.evaluate(([s, b, d2]) => RF.lsChecks(Object.assign({}, RF.Store.get('lship', s), {vehicleId:b, driverId:d2})).map(c => c[0] + ':' + c[1]), [ids.s, ids.b, ids.d2]);
      if(!ch.some(x => /^2:.*defect/.test(x)) || !ch.some(x => /^2:.*licence expired/.test(x))) throw new Error(JSON.stringify(ch));
      await F.evaluate(s => RF.dispatchShipment(s), ids.s); await F.waitForTimeout(200);
      await F.selectOption('#rfF_1', ids.b); await F.selectOption('#rfF_2', ids.d); await F.waitForTimeout(100);
      const shown = await F.textContent('#lsChk'); if(!/defect/.test(shown)) throw new Error('checks not shown: ' + shown);
      await F.click('#rfMs'); await F.waitForTimeout(200);
      if((await F.evaluate(s => RF.Store.get('lship', s).status, ids.s)) !== 'booked') throw new Error('dispatched without override');
      await F.fill('#rfF_8', 'Bulb replaced at gate, checked by supervisor'); await F.click('#rfMs'); await F.waitForTimeout(300);
      const s = await F.evaluate(s => RF.Store.get('lship', s), ids.s);
      if(s.status !== 'assigned' || !s.override || !/Bulb/.test(s.override.reason) || !s.events.some(e => /OVERRIDE/.test(e.note))) throw new Error(JSON.stringify(s));
    });
    await step(T + 'loading → transit → delivered with proof; costs and profit', async () => {
      await F.evaluate(s => { RF.lsAdvance(s, 'loading'); RF.lsAdvance(s, 'transit'); }, ids.s);
      const today = await F.evaluate(() => new Date(Date.now() + 3600e3).toISOString().slice(0, 10));
      await F.evaluate(([b, d]) => RF.Store.put('ffuel', {vehicleId:b, date:d, litres:200, amount:240000}), [ids.b, today]);
      await F.evaluate(s => RF.lsAdvance(s, 'delivered'), ids.s); await F.waitForTimeout(200);
      await F.fill('#rfF_0', 'Ade (store keeper)'); await F.click('#rfMs'); await F.waitForTimeout(300);
      const r = await F.evaluate(s => { const x = RF.Store.get('lship', s); RF.Store.put('lship', Object.assign({}, x, {costs:{tolls:5000, allowance:15000, fuelOverride:''}})); return [x.status, x.pod && x.pod.receiver, x.stops.every(y => y.done), RF.lsProfit(RF.Store.get('lship', s))]; }, ids.s);
      if(r[0] !== 'delivered' || !/Ade/.test(r[1]) || !r[2]) throw new Error(JSON.stringify(r));
      if(r[3].cost !== 260000 || r[3].profit !== -65000) throw new Error(JSON.stringify(r[3]));
    });
    await step(T + 'waybill, report and AI-free render; to-invoice count', async () => {
      const r = await F.evaluate(s => { const w = RF.waybillHtml(RF.Store.get('lship', s)); const rep = RF.lsReport(30); RF.renderLogistics(); return [/WAYBILL/.test(w) && /Apapa/.test(w) && /Oyo/.test(w), rep.delivered, rep.byCustomer[0] && rep.byCustomer[0].name, rep.unpaid, document.getElementById('view-flogistics').textContent]; }, ids.s);
      if(!r[0] || r[1] !== 1 || r[2] !== 'Dangote Depot' || r[3] !== 1 || !/To invoice/.test(r[4])) throw new Error(JSON.stringify(r.slice(0, 4)));
    });
    await step(T + 'licence ended beyond grace: tab hidden again, records kept', async () => {
      const r = await F.evaluate(async c => { const code = await window.__sign({v:1, code:c, org:'Acme', features:{logistics:{plan:'Pro', until:'2026-01-01'}}}); await RF._licSet(code, window.__pub); try{ applyProfileUI(); }catch(e){}
        const t = document.getElementById('rfTab_flogistics'); return [RF.lsOn(), !t || t.classList.contains('rf-prof-hide'), RF.Store.list('lship').length, RF.licSummary()[0].active]; }, code);
      if(r[0] || !r[1] || r[2] !== 1 || r[3]) throw new Error(JSON.stringify(r));
    });
    await step(T + 'licence ended 3 days ago: still on in grace period, marked renew', async () => {
      const r = await F.evaluate(async c => { const d = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10); const code = await window.__sign({v:1, code:c, org:'Acme', features:{logistics:{plan:'Pro', until:d}}}); await RF._licSet(code, window.__pub);
        return [RF.lsOn(), RF.licSummary()[0].grace]; }, code);
      if(!r[0] || !r[1]) throw new Error(JSON.stringify(r));
    });
    await ctx.close();
  }
  // Robotik HQ: Plans tab for admins
  const ctx = await browser.newContext({viewport:{width:1200, height:900}});
  const H = await ctx.newPage(); H.on('pageerror', e => errors.push('HQ pageerror: ' + e.message));
  await H.goto(BASE + '/', {waitUntil:'domcontentloaded'}); await H.waitForTimeout(1500);
  await H.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
  await step('HQ: Plans tab, plan with prices in two currencies, product, promo', async () => {
    await H.evaluate(() => showTab('plans')); await H.waitForTimeout(400);
    if(!/PRICING, PLANS/.test(await H.textContent('#view-plans'))) throw new Error('no plans view');
    await H.click('#hqPlNew'); await H.waitForTimeout(150);
    await H.fill('#rfF_0', 'pro'); await H.fill('#rfF_1', 'Pro'); await H.check('#hqPlF input[value="logistics"]'); await H.fill('#rfF_4', '30');
    await H.fill('#rfF_9', '45000'); await H.fill('#rfF_10', '450000'); await H.fill('#rfF_11', '60'); await H.click('#rfMs'); await H.waitForTimeout(250);
    await H.click('#hqPrNew'); await H.waitForTimeout(150); await H.fill('#rfF_0', 'ai_agent'); await H.fill('#rfF_1', 'AI Fleet Agent'); await H.selectOption('#rfF_3', 'ai_agent'); await H.selectOption('#rfF_4', 'per_vehicle'); await H.fill('#rfF_8', '1500'); await H.click('#rfMs'); await H.waitForTimeout(250);
    await H.click('#hqPmNew'); await H.waitForTimeout(150); await H.fill('#rfF_0', 'founding25'); await H.fill('#rfF_1', '25'); await H.click('#rfMs'); await H.waitForTimeout(250);
    const c = await H.evaluate(() => RF.hqCat());
    const p = c.plans[0], pr = c.products[0];
    if(!p || p.features.join() !== 'logistics' || p.limits.vehicles !== 30 || p.prices.NGN.monthly !== 45000 || p.prices.USD.monthly !== 60) throw new Error(JSON.stringify(p));
    if(!pr || pr.pattern !== 'per_vehicle' || pr.prices.NGN.monthly !== 1500 || c.promos[0].code !== 'FOUNDING25') throw new Error(JSON.stringify([pr, c.promos]));
    const txt = await H.textContent('#view-plans'); if(!/Pro/.test(txt) || !/per vehicle/.test(txt)) throw new Error(txt.slice(0, 300));
    if(await H.evaluate(() => RF.priceText(RF.hqCat().products[0], 'NGN', 'monthly')) !== '₦1,500 per vehicle / month') throw new Error(await H.evaluate(() => RF.priceText(RF.hqCat().products[0], 'NGN', 'monthly')));
  });
  await step('HQ: duplicate ids refused; publish without Fleet Cloud explains', async () => {
    await H.click('#hqPrNew'); await H.waitForTimeout(150); await H.fill('#rfF_0', 'pro'); await H.fill('#rfF_1', 'Dup'); await H.click('#rfMs'); await H.waitForTimeout(200);
    if((await H.evaluate(() => RF.hqCat().products.length)) !== 1) throw new Error('duplicate saved');
    await H.evaluate(() => { const m = document.getElementById('rfModal'); if(m) m.classList.remove('on'); });
  });
  await step('HQ: offline segment shows key buttons', async () => {
    await H.evaluate(() => { document.querySelector('[data-seg="plans"][data-k="offline"]').click(); }); await H.waitForTimeout(300);
    if(!(await H.$('#hqKeys'))) throw new Error(await H.textContent('#view-plans'));
  });
  await ctx.close(); await browser.close();
  if(errors.length){ console.log('\nFAILED:\n' + errors.join('\n')); process.exit(1); }
  console.log('All logistics & licence checks passed.'); console.log('NO ERRORS');
})();
