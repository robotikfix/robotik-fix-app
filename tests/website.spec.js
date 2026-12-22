// ROBOTIK Ecosystem website V3.0: navigation and accessibility on phone, tablet and desktop. Every internal link opens,
// every page has one h1, a language, a title, a skip link and alt text; the signpost works by keyboard; colours pass
// WCAG AA contrast; no page scrolls sideways on a phone; the strict security policy causes no errors; statuses stay honest.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const BASE = (process.env.RF_BASE || 'http://localhost:8080/') + 'ecosystem/', errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const pages = ['index.html', 'plans.html', 'motami.html', 'wakafleet.html', 'wakafleetglobal.html', 'aikipro.html', 'aikibridge.html', 'egoaiki.html', 'hanyago.html', 'wakafuel.html', 'mechsabi.html', 'coolkampe.html'];
  const ctx = await browser.newContext({viewport:{width:1366, height:900}}); const p = await ctx.newPage(); const cons = [];
  p.on('console', m => { if(m.type() === 'error' && !/frame-ancestors/.test(m.text())) cons.push(m.text()); }); p.on('pageerror', e => cons.push(e.message));
  await step('every page has a language, a title, one h1, a skip link, a main landmark and alt text on images', async () => {
    for(const f of pages){ await p.goto(BASE + f);
      const r = await p.evaluate(() => ({lang:document.documentElement.lang, title:document.title, h1:document.querySelectorAll('h1').length, skip:!!document.querySelector('a.skip[href="#main"]'), main:!!document.querySelector('main#main'), noalt:[...document.images].filter(i => !i.hasAttribute('alt')).length}));
      if(!r.lang || !r.title || r.h1 !== 1 || !r.skip || !r.main || r.noalt) throw new Error(f + ' ' + JSON.stringify(r)); }
  });
  await step('every product name carries "by Robotik", and the parent brand and tagline are on every page', async () => {
    for(const f of pages){ await p.goto(BASE + f); const t = await p.textContent('body');
      if(!/ROBOTIK Ecosystem/.test(t) || !/Born in Nigeria\. Built for the World\./.test(t)) throw new Error(f);
      const plates = await p.$$eval('.plate', a => a.map(x => x.textContent)); if(plates.some(x => !/by Robotik/.test(x))) throw new Error(f + ' plate without endorsement'); }
  });
  await step('every internal link opens (no broken links)', async () => {
    const seen = new Set();
    for(const f of pages){ await p.goto(BASE + f); (await p.$$eval('a[href]', a => a.map(x => x.href))).filter(h => h.startsWith(BASE)).forEach(h => seen.add(h.split('#')[0])); }
    for(const h of seen){ const r = await p.request.get(h); if(r.status() !== 200) throw new Error(h + ' ' + r.status()); }
  });
  await step('the signpost works with the keyboard: choosing "I run a garage" shows only the garage products', async () => {
    await p.goto(BASE + 'index.html'); await p.focus('.dest[data-to=garage]'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    const vis = await p.$$eval('.prod', r => r.filter(x => !x.hidden).map(x => x.querySelector('.plate b').textContent));
    if(vis.join() !== 'AikiPro,AikiBridge,CoolKampe') throw new Error(vis.join());
    if(await p.getAttribute('.dest[data-to=garage]', 'aria-pressed') !== 'true') throw new Error('not marked pressed');
    if(!/3 products/.test(await p.textContent('#count'))) throw new Error('count');
    await p.keyboard.press('Enter'); await p.waitForTimeout(200); if((await p.$$eval('.prod', r => r.filter(x => !x.hidden).length)) !== 10) throw new Error('second press does not show all');
  });
  await step('search finds products by what they do; an empty search result says what to do', async () => {
    await p.fill('#q', 'invoices'); const v = await p.$$eval('.prod', r => r.filter(x => !x.hidden).map(x => x.querySelector('.plate b').textContent)); if(!v.includes('AikiPro') || !v.includes('EgoAiki')) throw new Error(v.join());
    await p.fill('#q', 'zzzz'); if(!/Try another word/.test(await p.textContent('#count'))) throw new Error('no help'); await p.fill('#q', '');
  });
  await step('keyboard focus is visible (yellow outline)', async () => {
    await p.goto(BASE + 'index.html'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
    const o = await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).outlineColor);
    if(!/solid/.test(o) || !/245, 184, 0/.test(o)) throw new Error(o);
  });
  await step('text colours pass WCAG AA contrast (4.5:1 body, 3:1 large)', async () => {
    const lum = c => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
    const bad = [];
    for(const f of ['index.html', 'aikipro.html', 'plans.html']){ await p.goto(BASE + f);
      const items = await p.evaluate(() => { const bg = el => { while(el){ const c = getComputedStyle(el).backgroundColor; if(c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; el = el.parentElement; } return 'rgb(255, 255, 255)'; };
        return [...document.querySelectorAll('p,li,a,h1,h2,h3,b,small,td,th,dt,dd,span,button,label')].filter(e => e.offsetParent && e.textContent.trim() && !e.closest('.prod.lit')).slice(0, 400).map(e => ({t:e.textContent.trim().slice(0, 30), fg:getComputedStyle(e).color, bg:bg(e), size:parseFloat(getComputedStyle(e).fontSize), w:+getComputedStyle(e).fontWeight})); });
      items.forEach(i => { const r = ratio(i.fg, i.bg), need = (i.size >= 24 || (i.size >= 18.66 && i.w >= 700)) ? 3 : 4.5; if(r < need) bad.push(f + ': "' + i.t + '" ' + r.toFixed(2)); }); }
    if(bad.length) throw new Error(bad.slice(0, 5).join(' | '));
  });
  await step('phone (390 px) and tablet (820 px): nothing scrolls sideways', async () => {
    for(const [w, h] of [[390, 844], [820, 1180]]){ const q = await browser.newPage({viewport:{width:w, height:h}});
      for(const f of pages){ await q.goto(BASE + f); const over = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if(over > 1) throw new Error(f + ' at ' + w + 'px: ' + over + 'px'); }
      await q.close(); }
  });
  await step('honest statuses: fuel card partnerships and digital AC gauges are not shown as working', async () => {
    await p.goto(BASE + 'wakafuel.html'); const f = await p.textContent('main'); if(!/not operating/.test(f) || !/Planned: fuel card partnerships/.test(f)) throw new Error('fuel');
    await p.goto(BASE + 'coolkampe.html'); if(!/not available yet/.test(await p.textContent('main'))) throw new Error('ac');
    await p.goto(BASE + 'egoaiki.html'); if(!/not sold as a standalone application/.test(await p.textContent('main'))) throw new Error('erp');
    await p.goto(BASE + 'plans.html'); if(!/WakaFleet/.test(await p.textContent('.model div:first-child'))) throw new Error('fleet not under Free');
  });
  await step('no errors in the browser under the strict security policy; no request leaves the site', async () => {
    const ext = []; const q = await browser.newPage(); q.on('request', r => { const u = r.url(); if(!u.startsWith(BASE) && !u.startsWith('data:')) ext.push(u); });
    for(const f of pages) await q.goto(BASE + f); await q.close();
    if(cons.length) throw new Error(cons.slice(0, 3).join(' | ')); if(ext.length) throw new Error('external: ' + ext.slice(0, 3).join(', '));
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
