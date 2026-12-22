// v10.7 Robotik AI: photo check, manuals library, read aloud, settings, AC second opinion — against a mock Ollama (no real model needed)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = []; let fails = 0; const seen = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ fails++; errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  const vec = t => { const v = new Array(32).fill(0); (String(t).toLowerCase().match(/[a-z]+/g) || []).forEach(w => { let h = 0; for(const c of w) h = (h * 31 + c.charCodeAt(0)) % 32; v[h] += 1; }); return v; };
  async function mockOllama(ctx){
    await ctx.route('http://localhost:11434/**', async route => {
      const u = route.request().url(), body = route.request().postData() ? JSON.parse(route.request().postData()) : {};
      seen.push(u.replace('http://localhost:11434', '') + (body.model ? ' ' + body.model : ''));
      const json = o => route.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(o)});
      if(u.endsWith('/api/tags')) return json({models:[{name:'phi4-mini:latest'}, {name:'qwen2.5vl:7b'}, {name:'nomic-embed-text:latest'}]});
      if(u.endsWith('/api/embed')) return json({embeddings:body.input.map(vec)});
      if(u.endsWith('/api/chat')){ const last = body.messages[body.messages.length - 1], sys = body.messages[0].content;
        if(last.images && last.images.length) return json({message:{content:'PHOTO-OK: worn brake pad, check soon'}});
        if(/JSON array of tool ids/.test(sys)) return json({message:{content:'["receivables"]'}});
        return json({message:{content:'MOCK-ANSWER ' + (/Manual passages/.test(last.content) ? 'cites [1]' : 'no manuals') + (/(AC Gauge Doctor|CoolKampe) report/.test(last.content) ? ' AC-REPORT-SEEN' : '') + (/DRAFT/.test(last.content) ? ' DRAFT letter' : '')}}); }
      return route.fulfill({status:404, body:'{}'});
    });
  }
  const manual = path.join(os.tmpdir(), 'hilux-manual.txt');
  fs.writeFileSync(manual, '[page 12] Front brake pads: minimum thickness 1.0 mm. Replace pads in pairs. Torque caliper bolts to 34 Nm.\n\n[page 40] Engine oil capacity with filter 5.5 litres, grade 5W-30.\n\n[page 41] Coolant: use Toyota Super Long Life coolant, never plain water.');
  const png = path.join(os.tmpdir(), 'pad.png');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64'));

  const ctx = await browser.newContext({viewport:{width:390, height:844}}); await mockOllama(ctx);
  // local-AI tests: this context runs as if no Robotik AI server were set (the live ai-config.js points at ai.robotikfix.com)
  await ctx.route('**/app/ai-config.js*', r => r.fulfill({status:200, contentType:'application/javascript', body:"window.RAI_SERVER = '';"}));
  const W = await ctx.newPage(); W.on('pageerror', e => errors.push('workshop pageerror: ' + e.message)); W.on('dialog', d => d.accept());
  await W.goto(BASE + '/', {waitUntil:'domcontentloaded'}); await W.waitForTimeout(1500);
  await W.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });

  await step('AI kit loaded and the new assistant replaces the old one', async () => {
    const r = await W.evaluate(() => [typeof RAI, RAI.version, typeof RF.rfAiLibrary, RAI.cfg().vision]);
    if(r[0] !== 'object' || r[1] !== '1.1' || r[2] !== 'function' || r[3] !== 'qwen2.5vl:7b') throw new Error(JSON.stringify(r));
    await W.evaluate(() => RF.rfAiOpen()); await W.waitForTimeout(200);
    for(const id of ['#rfAiLib', '#rfAiLibBtn', '#rfAiSet', '#rfAiTech', '#rfAiPhoto']) if(!(await W.$(id))) throw new Error('missing ' + id);
  });
  await step('settings: test connection reports the three models', async () => {
    await W.click('#rfAiSet'); await W.waitForTimeout(200); await W.click('#raiTest'); await W.waitForTimeout(600);
    const t = await W.textContent('#raiSt'); if(!/Connected. Text model ready · photo model ready · manuals model ready/.test(t)) throw new Error(t);
    await W.fill('#raiSrv', 'http://192.168.1.5:11434'); await W.click('#raiSave'); const bad = await W.textContent('#raiSt'); if(!/must be/.test(bad)) throw new Error('plain http LAN address accepted: ' + bad);
    await W.click('#raiBack'); await W.waitForTimeout(200);
  });
  await step('manuals library: admin adds a manual, indexed with smart search', async () => {
    await W.click('#rfAiLibBtn'); await W.waitForTimeout(200); await W.setInputFiles('#raiFile', manual); await W.waitForTimeout(1500);
    const t = await W.textContent('#raiLibSt'), list = await W.textContent('#raiLibList');
    if(!/hilux-manual.txt added — \d+ passages\.$/.test(t.trim()) || !/smart search/.test(list)) throw new Error(t + ' | ' + list);
    await W.click('#raiLibBack'); await W.waitForTimeout(300);
  });
  await step('a text PDF is read page by page (pdf.js, on the device)', async () => {
    const T = await ctx.newPage(); await T.setContent('<h1>Hilux wiring notes</h1><p>Fuel pump relay is in the engine bay fuse box, slot R4.</p>'); const pdf = path.join(os.tmpdir(), 'wiring-notes.pdf'); await T.pdf({path:pdf}); await T.close();
    await W.click('#rfAiLibBtn'); await W.waitForTimeout(200); await W.setInputFiles('#raiFile', pdf); await W.waitForTimeout(3000);
    const t = await W.textContent('#raiLibSt'); if(!/wiring-notes.pdf added — \d+ passages/.test(t)) throw new Error(t);
    await W.click('#raiLibBack'); await W.waitForTimeout(300);
    const hits = await W.evaluate(() => RAI.lib.search('fuel pump relay', {semantic:false})); if(!hits.length || hits[0].doc !== 'wiring-notes.pdf' || hits[0].page !== '1') throw new Error(JSON.stringify(hits).slice(0, 200));
  });
  await step('built-in mode (no AI) finds the manual page by keyword', async () => {
    if(!(await W.isChecked('#rfAiLib'))) throw new Error('library not ticked');
    await W.fill('#rfAiInput', 'caliper bolt torque'); await W.click('#rfAiAsk'); await W.waitForTimeout(500);
    const o = await W.textContent('#rfAiOutput'); if(!/From your manuals/.test(o) || !/34 Nm/.test(o) || !/page 12/.test(o)) throw new Error(o.slice(0, 300));
  });
  await step('local AI: records + manual passages, answer lists its sources', async () => {
    await W.selectOption('#rfAiMode', 'ollama'); await W.check('#rfAiConsent'); await W.fill('#rfAiInput', 'brake pad minimum thickness and who owes us money'); await W.click('#rfAiAsk'); await W.waitForTimeout(1500);
    const o = await W.textContent('#rfAiOutput'), s = await W.textContent('#rfAiStatus');
    if(!/MOCK-ANSWER cites \[1\]/.test(o) || !/— Sources —/.test(o) || !/receivables:/.test(o) || !/📚 Manuals:\n\[1\] hilux-manual.txt, page 12/.test(o) || !/Local AI on this computer \(phi4-mini\)/.test(s)) throw new Error(o.slice(0, 400) + ' | ' + s);
  });
  await step('photo check goes to the vision model', async () => {
    await W.setInputFiles('#rfAiPhoto', png); await W.waitForTimeout(500);
    if(!(await W.isVisible('#rfAiThumb'))) throw new Error('no thumbnail');
    await W.fill('#rfAiInput', 'what is this?'); await W.click('#rfAiAsk'); await W.waitForTimeout(1200);
    const o = await W.textContent('#rfAiOutput'), s = await W.textContent('#rfAiStatus');
    if(!/PHOTO-OK/.test(o) || !/📷 Your photo/.test(o) || !/qwen2.5vl:7b/.test(s) || !seen.some(x => /api\/chat qwen2.5vl:7b/.test(x))) throw new Error(o + ' | ' + s);
  });
  await step('without consent the local AI is not called', async () => {
    const before = seen.length; await W.uncheck('#rfAiConsent'); await W.click('#rfAiNoPhoto'); await W.fill('#rfAiInput', 'summary'); await W.click('#rfAiAsk'); await W.waitForTimeout(600);
    const s = await W.textContent('#rfAiStatus'); if(!/Tick the box/.test(s) || seen.slice(before).some(x => /chat/.test(x))) throw new Error(s);
  });

  await step('AC Gauge Doctor: local AI second opinion reads the report', async () => {
    const A = await ctx.newPage(); A.on('pageerror', e => errors.push('ac pageerror: ' + e.message));
    await A.goto(BASE + '/ac/', {waitUntil:'domcontentloaded'}); await A.waitForTimeout(800);
    await A.click('[data-s="under"]'); await A.click('#go'); await A.waitForTimeout(400);
    await A.click('#raiAc summary'); await A.click('#raiAcGo'); await A.waitForTimeout(1000);
    const o = await A.textContent('#raiAcOut'); if(!/AC-REPORT-SEEN/.test(o) || !/Second opinion from the Local AI on this computer \(phi4-mini\)/.test(o)) throw new Error(o + ' | ' + await A.textContent('#raiAcSt'));
    await A.setInputFiles('#raiAcPhoto', png); await A.waitForTimeout(400); await A.click('#raiAcGo'); await A.waitForTimeout(1000);
    if(!/PHOTO-OK/.test(await A.textContent('#raiAcOut'))) throw new Error('photo not used');
  });

  await step('server mode: with the Robotik AI server address set, the AC app uses it and refuses to send without a sign-in', async () => {
    const c2 = await browser.newContext({viewport:{width:390, height:844}}); let hdr = '';
    await c2.route('**/app/ai-config.js*', r => r.fulfill({status:200, contentType:'application/javascript', body:"window.RAI_SERVER = 'https://ai.test.robotik';"}));
    await c2.route('https://ai.test.robotik/**', r => { hdr = r.request().headers()['x-robotik-app'] || hdr; const b = r.request().postData() ? JSON.parse(r.request().postData()) : {};
      return r.fulfill({status:200, contentType:'application/json', headers:{'Access-Control-Allow-Origin':'*'}, body:JSON.stringify(r.request().url().endsWith('/api/tags') ? {models:[]} : {message:{content:'SERVER-ANSWER ' + b.model}})}); });
    const A = await c2.newPage(); A.on('pageerror', e => errors.push('ac server pageerror: ' + e.message));
    await A.goto(BASE + '/ac/', {waitUntil:'domcontentloaded'}); await A.waitForTimeout(800);
    const r = await A.evaluate(() => [RAI.remote(), RAI.fixed, RAI.cfg().server, document.getElementById('raiAcWhere').textContent]);
    if(!r[0] || !r[1] || r[2] !== 'https://ai.test.robotik' || !/MechSabi AI server/.test(r[3])) throw new Error(JSON.stringify(r));
    await A.evaluate(() => { try{ RAI.setCfg({server:'http://localhost:11434'}); }catch(e){} });
    if(await A.evaluate(() => RAI.cfg().server) !== 'https://ai.test.robotik') throw new Error('a user could switch away from the company server');
    await A.click('[data-s="under"]'); await A.click('#go'); await A.waitForTimeout(300); await A.click('#raiAc summary'); await A.click('#raiAcGo'); await A.waitForTimeout(800);
    // v10.7.2: the server needs a signed-in account; the stand-alone AC app has none, so nothing is sent and it says so
    const st2 = await A.textContent('#raiAcSt'); if(!/Sign in to your Robotik account/.test(st2) || hdr) throw new Error(st2 + ' hdr=' + hdr);
    await c2.close();
  });
  for(const app of ['fleet', 'partner', 'garage', 'fleet-global']) await step(app + ': the new assistant is loaded', async () => {
    const P = await ctx.newPage(); P.on('pageerror', e => errors.push(app + ' pageerror: ' + e.message));
    await P.goto(BASE + '/' + app + '/', {waitUntil:'domcontentloaded'}); await P.waitForTimeout(1500);
    const r = await P.evaluate(() => [typeof RAI, typeof RF.rfAiLibrary, RAI.cfg().chat]); if(r[0] !== 'object' || r[1] !== 'function' || r[2] !== 'phi4-mini') throw new Error(JSON.stringify(r));
    await P.close();
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(fails ? 1 : 0);
})();
