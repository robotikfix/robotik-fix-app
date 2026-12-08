const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  const R = await mk('http://localhost:8080/index.html', 'ROOT');
  await step('colourful by default: 3D icon on every tab, 3D tiles, greeting', async () => {
    const r = await R.evaluate(() => [document.body.classList.contains('rf-fun'), [...document.querySelectorAll('.tabs button')].filter(b => !b.querySelector('.rf3d')).map(b => b.id), document.querySelectorAll('#view-home .rf-tile .rf3d').length, document.querySelectorAll('#view-home .rf-tile').length, !!document.querySelector('#view-home .rf-hello')]);
    if(!r[0] || r[1].length || !r[2] || r[2] !== r[3] || !r[4]) throw new Error(JSON.stringify(r));
    const t = await R.textContent('#rfTab_home'); if(t.trim() !== 'Home') throw new Error('tab label: ' + t);
  });
  await step('tab labels that change (Partners (n)) keep their 3D icon', async () => {
    await R.evaluate(() => { document.getElementById('rfTab_partners').textContent = 'Partners (3)'; }); await R.waitForTimeout(100);
    const r = await R.evaluate(() => { const b = document.getElementById('rfTab_partners'); return [!!b.querySelector('.rf3d'), b.textContent.trim()]; }); if(!r[0] || r[1] !== 'Partners (3)') throw new Error(JSON.stringify(r));
  });
  await step('tapping a tile ripples; saving shows confetti', async () => {
    const box = await R.locator('#view-home .rf-tile').first().boundingBox(); await R.mouse.move(box.x + 20, box.y + 20); await R.mouse.down();
    const rp = await R.evaluate(() => !!document.querySelector('.rf-ripple')); await R.mouse.up(); if(!rp) throw new Error('no ripple');
    await R.evaluate(() => toast('Record saved.')); const cf = await R.evaluate(() => !!document.querySelector('.rf-confetti')); if(!cf) throw new Error('no confetti');
    await R.evaluate(() => toast('Could not save — no internet', true)); await R.waitForTimeout(1800); if(await R.evaluate(() => !!document.querySelector('.rf-confetti'))) throw new Error('confetti stuck or on an error');
  });
  await step('documents print and make PDFs exactly as before', async () => {
    await R.evaluate(() => window.showTab('doc')); await R.waitForTimeout(400);
    const plain = await R.evaluate(() => { document.body.classList.add('pdf-mode'); const h = getComputedStyle(document.querySelector('.card h2')).backgroundImage, c = getComputedStyle(document.querySelector('.card')).borderRadius, bg = getComputedStyle(document.body).backgroundImage; document.body.classList.remove('pdf-mode'); return [h, c, bg]; });
    if(plain[0] !== 'none' || plain[1] !== '10px' || plain[2] !== 'none') throw new Error('PDF styling changed: ' + plain);
    await R.emulateMedia({media:'print'}); const pr = await R.evaluate(() => [getComputedStyle(document.querySelector('.card h2')).backgroundImage, getComputedStyle(document.body).backgroundImage]); await R.emulateMedia({media:'screen'});
    if(pr[0] !== 'none' || pr[1] !== 'none') throw new Error('print styling changed: ' + pr);
  });
  await step('Setup → Appearance → Classic brings back the old look (and it stays)', async () => {
    await R.evaluate(() => window.showTab('sync')); await R.waitForTimeout(500); await c(R, '#rfLook [data-look=classic]'); await R.waitForTimeout(300);
    let r = await R.evaluate(() => [document.body.classList.contains('rf-fun'), document.querySelectorAll('.tabs .rf3d').length, document.getElementById('rfTab_home').textContent]); if(r[0] || r[1] || r[2] !== '🏠 Home') throw new Error(JSON.stringify(r));
    await R.reload(); await R.waitForTimeout(1500); r = await R.evaluate(() => [document.body.classList.contains('rf-fun'), document.querySelectorAll('.tabs .rf3d').length]); if(r[0] || r[1]) throw new Error('classic not kept');
    await R.evaluate(() => window.showTab('sync')); await R.waitForTimeout(500); await c(R, '#rfLook [data-look=fun]'); await R.uncheck('#rfMotion'); await R.waitForTimeout(200);
    r = await R.evaluate(() => [document.body.classList.contains('rf-fun'), document.body.classList.contains('rf-still'), document.querySelectorAll('.tabs .rf3d').length > 5]); if(r.join() !== 'true,true,true') throw new Error(JSON.stringify(r));
    await R.evaluate(() => toast('Record saved.')); if(await R.evaluate(() => !!document.querySelector('.rf-confetti'))) throw new Error('confetti with animations off');
  });
  await step('AC Gauge Doctor opens from Home', async () => {
    await R.evaluate(() => window.showTab('acdoc')); await R.waitForTimeout(800); if(!(await R.isVisible('#acFrame'))) throw new Error('no AC Gauge Doctor');
  });
  for(const [u, n] of [['fleet/', 'FLEET'], ['partner/', 'PARTNER'], ['garage/', 'GARAGE']]){
    await step(n + ' app: 3D tabs and greeting, no errors', async () => {
      const P = await mk('http://localhost:8080/' + u, n); await P.waitForTimeout(800);
      const r = await P.evaluate(() => [[...document.querySelectorAll('.tabs button')].filter(b => !b.querySelector('.rf3d')).map(b => b.id), !!document.querySelector('#view-home .rf-hello')]);
      if(r[0].length || !r[1]) throw new Error(JSON.stringify(r)); await P.close(); });
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
