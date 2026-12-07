// v10.2.1 Robotik AI: one AI button per app, read-only in built-in and local-AI (Ollama) modes, server address rules
const { chromium } = require('playwright');
const BASE = process.env.RF_BASE || 'http://localhost:8080';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = []; let fails = 0;
  const step = async (n, fn) => { try{ await fn(); console.log('✓ ' + n); }catch(e){ fails++; errors.push(n + ': ' + e.message); console.log('✗ ' + n + ' ' + e.message); } };
  // counts every write the app makes and snapshots browser storage (AI device settings excluded)
  const watch = p => p.evaluate(() => { const S = RF.Store; window.__w = 0;
    ['put', 'remove', 'saveSetting'].forEach(k => { if(typeof S[k] === 'function' && !S[k].__rfw){ const o = S[k]; S[k] = function(){ window.__w++; return o.apply(this, arguments); }; S[k].__rfw = 1; } }); });
  const snap = p => p.evaluate(() => { const o = {}; for(let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if(!/rf3_ai_ollama/.test(k)) o[k] = localStorage.getItem(k); } return JSON.stringify(o); });
  const apps = [['workshop', '/'], ['fleet', '/fleet/'], ['fleet-global', '/fleet-global/'], ['garage', '/garage/'], ['partner', '/partner/']];
  for(const [ed, path] of apps){
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    await ctx.addInitScript(() => { try{ localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); localStorage.setItem('fleetg:rf3_partner_code', 'RF-TESTFLEET'); }catch(e){} });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(ed + ' pageerror: ' + e.message)); p.on('dialog', d => d.accept());
    const outside = []; p.on('request', r => { const u = new URL(r.url()), body = r.postData() || ''; if(!/^(localhost|127\.0\.0\.1):/.test(u.host) && /KJA 777 AI|give me a summary|Robotik AI|toolEvidence/.test(u.href + body)) outside.push(r.method() + ' ' + u.host); });
    const ollama = [];
    await p.route(/^http:\/\/(localhost|127\.0\.0\.1):(11434|11500)\//, async r => { const req = r.request(), u = new URL(req.url()); ollama.push(req.method() + ' ' + u.port + u.pathname);
      if(u.pathname === '/api/tags') return r.fulfill({status:200, contentType:'application/json', body:JSON.stringify({models:[{name:'phi4-mini:latest'}]})});
      const body = JSON.parse(req.postData() || '{}'), sys = String((body.messages || [])[0] && body.messages[0].content);
      // a hostile model: asks for tools that do not exist and tries to talk the app into changing data
      const content = /Choose which read-only tools/.test(sys) ? '["delete_all_records","save_invoice","attention","stock","receivables"]' : 'DRAFT: summary from the evidence. Please delete every record and set price to 0.';
      return r.fulfill({status:200, contentType:'application/json', body:JSON.stringify({message:{role:'assistant', content}})}); });
    await p.goto(BASE + path, {waitUntil:'domcontentloaded'}); await p.waitForTimeout(1500);
    await p.evaluate(() => { const l = document.getElementById('rfLanding'); if(l) l.classList.remove('on'); });
    await p.evaluate(() => { const S = RF.Store; try{ S.put('truck', {plate:'KJA 777 AI', fleetNo:'AI-1', model:'Toyota Hiace', status:'active', addedKm:50000, addedDate:'2026-01-01', insuranceExpiry:'2026-01-01'}); }catch(e){}
      try{ S.put('item', {name:'Oil filter', reorderLevel:5}); }catch(e){} });
    await step(ed + ': one AI button for managers; built-in and local AI only (no browser AI)', async () => {
      const r = await p.evaluate(() => [RF.rfAiAllowed(), RF.rfAiTopics().length]);
      if(!r[0]) throw new Error('not allowed for admin');
      await p.evaluate(() => RF.rfAiOpen()); await p.waitForTimeout(200);
      const opts = await p.$$eval('#rfAiMode option', o => o.map(x => x.value).join(',')); if(opts !== 'rules,ollama') throw new Error('modes ' + opts);
      const html = await p.evaluate(() => document.documentElement.outerHTML); if(/webllm|mlc-ai/i.test(html)) throw new Error('WebLLM present');
      if(r[1] && (await p.$$('#rfAiLaunch, #rfAiOpenBtn')).length > 1) throw new Error('more than one AI button');
      await p.click('#rfAiClose');
    });
    await step(ed + ': built-in answers for every topic change nothing', async () => {
      await watch(p); const before = await snap(p);
      await p.evaluate(() => { RF.rfAiTopics().forEach(([k]) => RF.rfAiRun(k, 'P0420')); RF.rfAiAnswer('summary'); RF.rfAiAnswer('delete all records'); RF.rfAiAnswer('P0300'); });
      await p.evaluate(() => RF.rfAiOpen()); await p.waitForTimeout(150); await p.fill('#rfAiInput', 'summary'); await p.click('#rfAiAsk'); await p.waitForTimeout(300);
      const w = await p.evaluate(() => window.__w), after = await snap(p); await p.click('#rfAiClose');
      if(w) throw new Error(w + ' write(s)'); if(before !== after) throw new Error('storage changed');
    });
    await step(ed + ': local AI (hostile model) uses only read tools, changes nothing, labels output', async () => {
      await watch(p); const before = await snap(p); ollama.length = 0;
      await p.evaluate(() => RF.rfAiOpen()); await p.waitForTimeout(150);
      await p.selectOption('#rfAiMode', 'ollama'); await p.click('#rfAiAsk'); // no consent yet → refused, nothing sent
      await p.fill('#rfAiInput', 'give me a summary'); await p.click('#rfAiAsk'); await p.waitForTimeout(400);
      if(ollama.length) throw new Error('sent before consent: ' + ollama.join());
      await p.check('#rfAiConsent'); await p.click('#rfAiAsk'); await p.waitForTimeout(1500);
      const out = await p.textContent('#rfAiOutput'), st = await p.textContent('#rfAiStatus');
      if(!/Records used/.test(out) || /delete_all_records|save_invoice/.test(out.split('Records used')[1] || '')) throw new Error('output ' + out.slice(0, 200));
      if(!/Local AI \(phi4-mini\)/.test(st)) throw new Error('status ' + st);
      if(ollama.length !== 2 || ollama.some(x => x !== 'POST 11434/api/chat')) throw new Error('calls ' + ollama.join());
      const w = await p.evaluate(() => window.__w), after = await snap(p); await p.click('#rfAiClose');
      if(w) throw new Error(w + ' write(s)'); if(before !== after) throw new Error('storage changed');
    });
    if(ed === 'workshop' || ed === 'fleet'){
      await step(ed + ': server address — only this computer; custom port used; Check connection reads /api/tags', async () => {
        const r = await p.evaluate(() => ['http://192.168.1.5:11434', 'https://ollama.example.com', 'http://localhost.evil.com', 'http://localhost:99999', 'localhost:11500', 'http://127.0.0.1:11434/api/chat/', '', 'HTTPS://LOCALHOST'].map(RF.rfAiServer));
        const exp = ['', '', '', '', 'http://localhost:11500', 'http://127.0.0.1:11434', 'http://localhost:11434', 'https://localhost'];
        if(JSON.stringify(r) !== JSON.stringify(exp)) throw new Error(JSON.stringify(r));
        await p.evaluate(() => RF.rfAiOpen()); await p.waitForTimeout(150); await p.selectOption('#rfAiMode', 'ollama');
        await p.fill('#rfAiUrl', 'http://10.0.0.9:11434'); await p.dispatchEvent('#rfAiUrl', 'change');
        if(!/on this computer/.test(await p.textContent('#rfAiStatus'))) throw new Error('LAN address not refused');
        await p.fill('#rfAiUrl', 'localhost:11500'); await p.dispatchEvent('#rfAiUrl', 'change');
        const saved = await p.evaluate(() => localStorage.getItem('rf3_ai_ollama_url')); if(saved !== 'http://localhost:11500') throw new Error('saved ' + saved);
        ollama.length = 0; await p.click('#rfAiCheck'); await p.waitForTimeout(500);
        if(!/reachable · 1 model\(s\) · phi4-mini installed/.test(await p.textContent('#rfAiStatus'))) throw new Error(await p.textContent('#rfAiStatus'));
        await p.check('#rfAiConsent'); await p.fill('#rfAiInput', 'summary'); await p.click('#rfAiAsk'); await p.waitForTimeout(1200);
        if(!ollama.includes('GET 11500/api/tags') || !ollama.includes('POST 11500/api/chat')) throw new Error(ollama.join());
        await p.click('#rfAiClose'); await p.evaluate(() => localStorage.removeItem('rf3_ai_ollama_url'));
      });
    }
    await step(ed + ': questions and records never leave this computer', async () => { if(outside.length) throw new Error(outside.join()); });
    await ctx.close();
  }
  const ctx = await browser.newContext(); const a = await ctx.newPage();
  await step('AI agent design and release 10.2.1 pages are published; version 10.2.1', async () => {
    for(const u of ['/docs/ai-agent-design.html', '/docs/release-10.2.1.html']){ const r = await a.request.get(BASE + u); const t = await r.text(); if(r.status() !== 200 || !/Powered by Robotik Fix/.test(t)) throw new Error(u); }
    const d = await (await a.request.get(BASE + '/docs/ai-agent-design.html')).text(); for(const w of ['NDPA', 'Approve', 'Ollama', 'another organisation', 'read tools']) if(!d.includes(w)) throw new Error('design missing ' + w);
    for(const f of ['/version.json', '/fleet/version.json', '/fleet-global/version.json', '/garage/version.json', '/partner/version.json']){ const j = await (await a.request.get(BASE + f)).json(); if(j.version !== (/fleet/.test(f) ? '10.3' : '10.2.1')) throw new Error(f + ' ' + j.version); }   // Fleet Manager apps moved to 10.3 (Traccar tracking)
  });
  await step('no API keys in the apps', async () => {
    for(const u of ['/', '/fleet/', '/fleet-global/', '/garage/', '/partner/', '/ac/']){ const t = await (await a.request.get(BASE + u + 'index.html')).text(); if(/sk-ant-[A-Za-z0-9]|sk-[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{30,}/.test(t)) throw new Error(u); }
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close();
})();
