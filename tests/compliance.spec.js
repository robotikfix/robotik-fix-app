// v11.7 launch checks: privacy, consent, cookies and accessibility on the websites, customer pages and every app.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..') + '/', B = 'http://localhost:8080/', AXE = fs.readFileSync(__dirname + '/vendor/axe.min.js', 'utf8');
(async () => {
  const b = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']}); const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 400)); errors.push(n); } };
  const outside = new Set(), orders = [];
  const ctxOf = async o => { const c = await b.newContext(Object.assign({viewport:{width:390, height:844}, bypassCSP:true}, o || {}));
    await c.route(u => !/^(http:\/\/localhost:8080|data:|blob:)/.test(u.href), r => { const u = new URL(r.request().url()); outside.add(u.host); if(/rf_partner_orders/.test(u.href) && r.request().method() === 'POST') orders.push(r.request().postData()); return r.abort(); });
    await c.addInitScript(() => { try{ ['robotik', 'global', 'partner'].forEach(k => sessionStorage.setItem('rf_co_' + k, '0')); }catch(e){} }); return c; };
  const axe = async (p, name) => { await p.evaluate(AXE + ';0'); const v = await p.evaluate(async () => (await axe.run(document, {runOnly:{type:'tag', values:['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}, resultTypes:['violations']})).violations.map(x => x.id + ' ' + x.nodes[0].html.slice(0, 120))); if(v.length) throw new Error(name + ': ' + v.join(' ; ')); };
  const c1 = await ctxOf({viewport:{width:1280, height:900}});
  const pages = ['website/index.html', 'website/business.html', 'legal/privacy.html', 'legal/terms.html', 'legal/cookies.html', 'legal/support.html', 'legal/refunds.html', 'legal/cyber.html', 'legal/dpa.html', 'legal/msa.html', 'legal/licence.html', 'reset.html', 'track.html', 'approve.html', 'garage/track.html', 'fleet/request.html', 'shipment.html', ...fs.readdirSync(ROOT + 'ecosystem').filter(f => /\.html$/.test(f)).map(f => 'ecosystem/' + f)];
  await step('websites, legal and customer pages: no WCAG A/AA problem, no cookies, nothing loaded from another company', async () => {
    for(const u of pages){ const p = await c1.newPage(); outside.clear(); await p.goto(B + u); await p.waitForTimeout(200); await axe(p, u); const o = [...outside].filter(h => !/robotikfix\.com$/.test(h)); if(o.length) throw new Error(u + ' loads ' + o.join()); await p.close(); }
    const k = await c1.cookies(); if(k.length) throw new Error('cookies ' + JSON.stringify(k));
  });
  await step('website: notice at the top, purpose beside the form, error said aloud, legal links in the footer', async () => {
    for(const f of ['index.html', 'business.html']){ const p = await c1.newPage(); await p.goto(B + 'website/' + f);
      const top = await p.$eval('.notice', e => e.getBoundingClientRect().top); if(top > 5 || !/sets no cookies/.test(await p.textContent('.notice'))) throw new Error('notice');
      if(!/only to reply to you/.test(await p.textContent('#use'))) throw new Error('purpose'); await p.click('#bookForm button[type=submit]');
      if(!/type your name/.test(await p.textContent('#nameErr')) || !(await p.evaluate(() => document.activeElement.id === 'fName'))) throw new Error('error message');
      for(const l of ['privacy', 'terms', 'cookies', 'refunds', 'support', 'cyber', 'dpa', 'msa']) if(!(await p.$(`footer a[href$="legal/${l}.html"]`))) throw new Error('footer ' + l);
      await p.keyboard.type('Ada'); await p.click('#bookForm button[type=submit]'); if(!(await p.isVisible('#waLink'))) throw new Error('form does not work'); await p.close(); }
  });
  await step('legal pages: name the real host, voice typing and rights; every link opens', async () => {
    const t = fs.readFileSync(ROOT + 'legal/privacy.html', 'utf8'); for(const w of ['Contabo', 'Voice typing', 'Brevo', 'Cloudflare', 'withdraw any consent', 'ndpc.gov.ng', '72 hours']) if(!t.includes(w)) throw new Error('missing ' + w);
    if(/Supabase/.test(t)) throw new Error('old host'); for(const f of ['privacy', 'terms', 'cookies', 'support', 'refunds', 'cyber', 'dpa', 'msa', 'licence']) for(const m of fs.readFileSync(ROOT + `legal/${f}.html`, 'utf8').matchAll(/href="([a-z]+\.html)"/g)) if(!fs.existsSync(ROOT + 'legal/' + m[1])) throw new Error(m[1]);
  });
  const c2 = await ctxOf();
  await step('test drive: contact details are not sent unless the person agrees', async () => {
    const p = await c2.newPage(); await p.goto(B + 'fleet/'); await p.waitForTimeout(1200); await p.fill('#twCo', 'Quiet Ltd'); await p.fill('#twName', 'Quiet'); await p.fill('#twPh', '08030000000'); await p.check('#twTerms');
    if(await p.isChecked('#twConsent')) throw new Error('ticked in advance'); orders.length = 0; await p.click('#twGo'); await p.waitForTimeout(1200); if(orders.length) throw new Error('sent ' + orders[0].slice(0, 100)); if(await p.isVisible('#flTrial.on')) throw new Error('did not start'); await p.close();
  });
  await step('app notice: shown once, closes with the keyboard, not on documents', async () => {
    const p = await c2.newPage(); await p.goto(B + 'garage/'); await p.waitForTimeout(1000); if(!/No cookies, no tracking/.test(await p.textContent('#rfNotice'))) throw new Error('none'); if(!(await p.$('#rfNotice.no-print'))) throw new Error('would print');
    await p.focus('#rfNoticeOk'); await p.keyboard.press('Enter'); await p.reload(); await p.waitForTimeout(1000); if(await p.$('#rfNotice')) throw new Error('shown again'); await p.close();
  });
  await step('every app screen: fields named, everything you can tap works from the keyboard, no WCAG A/AA problem', async () => {
    for(const [url, tabs] of [['garage/', ['home', 'doc', 'search', 'money', 'stock', 'crm', 'workshop', 'team', 'sync']], ['fleet/', ['home', 'fvehicles', 'fdrivers', 'fchecks', 'ffuel', 'fservice', 'fincidents', 'freports', 'sync']]]){
      const p = await c2.newPage(); await p.goto(B + url); await p.waitForTimeout(1200);
      for(const t of tabs){ await p.evaluate(t => window.showTab(t), t); await p.waitForTimeout(350); await axe(p, url + t);
        const bad = await p.evaluate(() => [...document.querySelectorAll('.app *')].filter(e => e.getClientRects().length && /cursor:\s*pointer/.test(e.getAttribute('style') || '') && !e.closest('a,button,label,summary,[tabindex],svg') && !(e.previousElementSibling && e.previousElementSibling.dataset.a11y)).map(e => e.outerHTML.slice(0, 100))); if(bad.length) throw new Error(url + t + ' not reachable: ' + bad[0]); }
      await p.close(); }
  });
  await step('keyboard: open a vehicle row with Enter; a pop-up keeps the focus inside, Escape closes it and focus returns', async () => {
    const p = await c2.newPage(); await p.goto(B + 'garage/'); await p.waitForTimeout(1000); await p.evaluate(() => window.showTab('stock')); await p.waitForTimeout(400);
    await p.focus('#rfAddItem').catch(() => {}); const id = await p.evaluate(() => { const x = [...document.querySelectorAll('#view-stock button')].find(y => /Add|＋/.test(y.textContent)); x.id = x.id || 'tAdd'; x.focus(); return x.id; });
    await p.keyboard.press('Enter'); await p.waitForTimeout(300); if(!(await p.isVisible('#rfModal.on'))) throw new Error('no pop-up'); for(let i = 0; i < 40; i++){ await p.keyboard.press('Tab'); if(!(await p.evaluate(() => document.getElementById('rfModal').contains(document.activeElement)))) throw new Error('focus escaped at ' + i); }
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); if(await p.isVisible('#rfModal.on')) throw new Error('Escape'); if((await p.evaluate(() => document.activeElement.id)) !== id) throw new Error('focus lost'); await p.close();
    const f = await c2.newPage(); await f.goto(B + 'fleet/'); await f.waitForTimeout(800); await f.evaluate(() => { RF.Store.put('truck', {plate:'KJA 777 AA', fleetNo:'T-07', type:'Truck', status:'active', km:1000, addedKm:1000}); window.showTab('fvehicles'); }); await f.waitForTimeout(500);
    await f.focus('[data-fo]'); const n0 = await f.evaluate(() => document.getElementById('view-fvehicles').innerHTML.length); await f.keyboard.press('Enter'); await f.waitForTimeout(400); if((await f.evaluate(() => document.getElementById('view-fvehicles').innerHTML.length)) <= n0) throw new Error('row did not open'); await f.close();
  });
  await step('keyboard: the damage diagram can be marked and cleared, and the cross never prints', async () => {
    const p = await c2.newPage(); await p.goto(B + 'garage/'); await p.waitForTimeout(900); await p.evaluate(() => { window.showTab('doc'); document.getElementById('docType').value = 'JOB CARD'; window.onDocTypeChange(); }); await p.waitForTimeout(300);
    await p.focus('#carSvgUnified'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter'); let n = await p.$$eval('.dmg-mark', a => a.length); if(n !== 1) throw new Error('marks ' + n); await p.keyboard.press('Enter'); n = await p.$$eval('.dmg-mark', a => a.length); if(n !== 0) throw new Error('not removed');
    await p.focus('#docDate'); if(await p.$('#carCross')) throw new Error('cross left behind'); await p.close();
  });
  await step('pages can be zoomed; the PDF tool and fonts come from our own server', async () => {
    for(const d of ['', 'garage/', 'partner/', 'fleet/', 'fleet-global/', 'sme/']){ const t = fs.readFileSync(ROOT + d + 'index.html', 'utf8'); if(/maximum-scale|user-scalable/.test(t)) throw new Error(d + ' zoom blocked'); if(/cdnjs|googleapis/.test(t)) throw new Error(d + ' outside code'); }
    const p = await c2.newPage(); await p.goto(B + 'garage/'); if(!(await p.evaluate(() => typeof html2pdf === 'function'))) throw new Error('PDF tool missing'); await p.close();
  });
  await b.close(); console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
