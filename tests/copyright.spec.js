// v9.9.1 copyright, licence and "Powered by Robotik Fix" credit across all editions
const { chromium } = require('playwright'); const fs = require('fs');
const R = require('path').resolve(__dirname, '..') + '/';
(async () => {
  const b = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await b.newContext({viewport:{width:390, height:844}}); await ctx.route('https://**.supabase.co/**', r => r.abort());
  await ctx.addInitScript(() => { try{ ['robotik', 'global', 'partner'].forEach(k => sessionStorage.setItem('rf_co_' + k, '0')); localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  await step('every published page and service worker carries the copyright notice; licence page and LICENSE exist', async () => {
    const pages = ['index.html', 'fleet/index.html', 'fleet-global/index.html', 'garage/index.html', 'partner/index.html', 'ac/index.html', 'approve.html', 'track.html', 'legal/terms.html', 'legal/privacy.html', 'legal/licence.html', 'legal/support.html', 'legal/refunds.html', 'legal/cyber.html', 'legal/dpa.html', 'legal/msa.html', 'reset.html'];
    for(const p of pages){ const h = fs.readFileSync(R + p, 'utf8'); if(!/All rights reserved\. Proprietary software/.test(h.slice(0, 600)) || !/<meta name="copyright"/.test(h)) throw new Error('no notice: ' + p); }
    for(const p of ['sw.js', 'fleet/sw.js', 'fleet-global/sw.js', 'garage/sw.js', 'partner/sw.js', 'ac/sw.js']) if(!fs.readFileSync(R + p, 'utf8').startsWith('/* (c) 2026 Robotik Fix')) throw new Error('sw: ' + p);
    const L = fs.readFileSync(R + 'LICENSE', 'utf8'); if(!/Copyright Act 2022/.test(L) || !/NOT open source/.test(L)) throw new Error('LICENSE');
    const t = fs.readFileSync(R + 'legal/terms.html', 'utf8'); if(!/Ownership\./.test(t) || !/licence\.html/.test(t)) throw new Error('terms');
  });
  for(const [ed, url, free] of [['robotik', '/', false], ['garage', '/garage/', true], ['partner', '/partner/', true], ['fleet', '/fleet/', true], ['fleet-global', '/fleet-global/', true]]){
    await step(ed + ': Setup shows copyright and licence' + (free ? '; "Powered by Robotik Fix" under the title' : '; no credit strip in the HQ app'), async () => {
      const p = await ctx.newPage(); const pe = []; p.on('pageerror', e => pe.push(e.message)); await p.goto('http://localhost:8080' + url); await p.waitForTimeout(1400);
      if(await p.isVisible('#flTrial.on')){ await p.fill('#twCo', 'Copy Test Ltd'); await p.fill('#twName', 'Tester'); await p.fill('#twPh', '08032516258'); await p.check('#twTerms'); await p.click('#twGo'); await p.waitForTimeout(1500); }
      await p.evaluate(() => window.showTab('sync')); await p.waitForTimeout(700);
      const c = await p.$('#rfCopyCard'); if(!c) throw new Error('no card'); const t = await c.textContent();
      if(!/© 2026 Robotik Fix Automobile Services Ltd\. All rights reserved\./.test(t) || !/Licence/.test(t)) throw new Error(t.slice(0, 200));
      const href = await c.$eval('a', a => a.href); const r = await p.request.get(href); if(r.status() !== 200 || !/Licence/.test(await r.text())) throw new Error('licence link ' + href);
      const pw = await p.$('#rfPowered'); if(!!pw !== free) throw new Error('powered strip ' + !!pw);
      if(pe.length) throw new Error(pe.join(' | ')); await p.close();
    });
  }
  await step('free editions: printed reports carry the credit; garage printed invoices too', async () => {
    const p = await ctx.newPage(); await p.goto('http://localhost:8080/fleet-global/'); await p.waitForTimeout(1200);
    const html = await p.evaluate(() => { let out = ''; window.open = () => ({document:{write(h){ out += h; }, close(){}}, focus(){}, print(){}}); RF.printHtmlDoc('<p>x</p>', 'T'); return out; });
    if(!/Powered by Robotik Fix/.test(html)) throw new Error('report: ' + html.slice(0, 150));
    const g = await ctx.newPage(); await g.goto('http://localhost:8080/garage/'); await g.waitForTimeout(1200);
    const f = await g.evaluate(() => RF.footerStripHtml()); if(!/Powered by Robotik Fix/.test(f)) throw new Error('garage footer ' + f.slice(0, 120));
    const h = await ctx.newPage(); await h.goto('http://localhost:8080/'); await h.waitForTimeout(1200);
    const f2 = await h.evaluate(() => RF.footerStripHtml()); if(/Powered by Robotik Fix/.test(f2)) throw new Error('HQ documents must not carry the credit');
  });
  await step('AC Gauge Doctor shows the copyright and licence', async () => {
    const p = await ctx.newPage(); await p.goto('http://localhost:8080/ac/'); await p.waitForTimeout(800);
    const t = await p.textContent('.rf-copy'); if(!/All rights reserved/.test(t)) throw new Error(t);
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await b.close(); process.exit(errors.length ? 1 : 0);
})();
