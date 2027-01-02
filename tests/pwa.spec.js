// PWA release checks for both editions: manifest + icons served, service worker installs, app opens offline,
// a new release replaces the old cache.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };
  for(const [ed, base] of [['main', 'http://localhost:8080/'], ['partner', 'http://localhost:8080/partner/'], ['fleet-global', 'http://localhost:8080/fleet-global/']]){
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    await step(ed + ': manifest valid and every icon loads', async () => {
      await p.goto(base + 'index.html'); await p.waitForTimeout(800);
      const href = await p.$eval('link[rel=manifest]', l => l.href); const m = await (await p.request.get(href)).json();
      if(!m.name || !m.start_url || m.display !== 'standalone' || !(m.icons || []).some(i => i.sizes === '512x512') || !(m.icons || []).some(i => i.sizes === '192x192')) throw new Error(JSON.stringify(m));
      for(const i of m.icons){ const r = await p.request.get(new URL(i.src, href).href); if(r.status() !== 200 || !(r.headers()['content-type'] || '').includes('png')) throw new Error(i.src + ' ' + r.status()); }
      const ati = await p.$eval('link[rel=apple-touch-icon]', l => l.href); if((await p.request.get(ati)).status() !== 200) throw new Error('apple-touch-icon');
    });
    await step(ed + ': service worker installs and controls the page', async () => {
      await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForTimeout(1000);
      const ok = await p.evaluate(() => !!navigator.serviceWorker.controller); if(!ok) throw new Error('not controlled');
      const keys = await p.evaluate(() => caches.keys()); if(!keys.some(k => /v11-20-0$/.test(k))) throw new Error(keys.join());
      const cached = await p.evaluate(async () => { const c = await caches.open((await caches.keys()).find(k => /v11-20-0$/.test(k))); return (await c.keys()).map(r => new URL(r.url).pathname); });
      for(const f of ['index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png']) if(!cached.some(u => u.endsWith(f))) throw new Error('not cached: ' + f);
      if(!cached.some(u => /\/app\/rf-ops\.[0-9a-f]+\.js$/.test(u))) throw new Error('shared app code not cached');
    });
    await step(ed + ': opens with no internet', async () => {
      await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(1200);
      const t = await p.title(); const v = await p.evaluate(() => window.RF && RF.version); if(!t || v !== '11.20.0') throw new Error(t + ' ' + v);
      await ctx.setOffline(false);
    });
    await step(ed + ': a new release replaces the old cache', async () => {
      const file = require('path').resolve(__dirname, '..') + '/' + (ed === 'main' ? '' : ed + '/') + 'sw.js', orig = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(file, orig.replace(/v11-20-0'/, "v11-99-0'"));
      try{ await p.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); }); await p.waitForTimeout(2500); }
      finally{ fs.writeFileSync(file, orig); }
      const keys = await p.evaluate(() => caches.keys()); if(!keys.some(k => /v11-99-0$/.test(k)) || keys.some(k => /v11-20-0$/.test(k))) throw new Error(keys.join());
    });
    await ctx.close();
  }
  await step('private-link and password pages are never kept on the phone', async () => { const x = await browser.newContext(), q = await x.newPage(); await q.goto('http://localhost:8080/index.html'); await q.evaluate(() => navigator.serviceWorker.ready); await q.waitForTimeout(1200); await q.reload(); await q.waitForTimeout(500);
    for(const u of ['approve.html?t=abc', 'reset.html?d=hq', 'track.html', 'shipment.html']){ await q.goto('http://localhost:8080/' + u); await q.waitForTimeout(300); }
    const k = await q.evaluate(async () => { const o = []; for(const n of await caches.keys()) for(const r of await (await caches.open(n)).keys()) o.push(r.url); return o; }); if(!k.some(z => /index\.html/.test(z))) throw new Error('nothing cached at all'); const bad = k.filter(z => /approve|reset|track|shipment/.test(z)); if(bad.length) throw new Error(bad.join()); await x.close(); });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close();
})();
