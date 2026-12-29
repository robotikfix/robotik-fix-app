const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 400)); errors.push(n); } };
  const mk = async () => { const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.route('https://ai.robotikfix.com/**', r => r.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*'}, contentType:'application/json', body:'{}'}));   // never the live server

    await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_start','tech'); });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json/i.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); }); p.on('dialog', d => d.accept());
    await p.goto(APP); await p.waitForTimeout(800); return p; };
  const ask = async (p, t, wait) => { await p.fill('#botIn', t); await p.click('#botSend'); await p.waitForTimeout(wait || 600); return (await p.$$eval('.bub.bot', x => x.map(e => e.textContent))).pop(); };
  const p = await mk();
  await step('vehicle understanding', async () => {
    const r = await p.evaluate(() => [RF.parseVehicle('oil capacity 2012 Toyota Camry LE'), RF.parseVehicle('P0420 on my 2010 Lexus RX350 KJA-123-AB'), RF.parseVehicle('2014 range rover sport coolant'), RF.parseVehicle('benz c300 2009 atf')]);
    const s = JSON.stringify(r); if(!(r[0].model === 'Camry LE' && r[0].year === '2012' && r[1].model === 'RX350' && r[1].vehReg === 'KJA 123 AB' && r[2].make === 'Land Rover' && r[3].make === 'Mercedes Benz' && r[3].model === 'c300')) throw new Error(s);
  });
  await step('free bot: trouble code with vehicle → meaning + links + report button', async () => {
    const t = await ask(p, 'P0420 2012 Toyota Camry'); if(!/Catalyst system efficiency/.test(t) || !t.includes('YouTube') || !t.includes('free assistant')) throw new Error(t);
    if(!(await p.textContent('.bot-veh')).includes('2012 Toyota Camry')) throw new Error('vehicle chip');
    const yt = await p.$$eval('.bub.bot a[href*="youtube"]', a => a.pop().href); if(!decodeURIComponent(yt).includes('2012 Toyota Camry')) throw new Error(yt);
  });
  await step('free bot: fluids without manual → one-tap LEMON links', async () => { const t = await ask(p, 'oil capacity'); if(!/LEMON|Fluids page/.test(t)) throw new Error(t); });
  await step('free bot: fluids from vehicle library, filtered to engine oil', async () => {
    await p.evaluate(() => RF.Store.put('vehspec', {make:'Toyota', year:'2012', model:'Camry LE', lemonUrl:'https://lemon-manuals.la/Toyota/2012/Camry%20LE/', fluids:{headers:['Fluid Type', 'Metric', 'Spec'], rows:[['Engine oil', '4.44 L', 'SAE 0W-20'], ['Automatic transmission fluid', '6.52 L', 'WS']]}}));
    const t = await ask(p, 'engine oil capacity 2012 Toyota Camry LE'); if(!t.includes('4.44 L') || t.includes('6.52 L')) throw new Error(t);
  });
  await step('free bot: history by registration + past fix shown on code', async () => {
    await p.evaluate(() => RF.Store.put('diag', {id:'d1', date:'2026-10-02', vehReg:'KJA 123 AB', make:'Toyota', year:'2012', model:'Camry LE', codes:[{code:'P0171', status:'Stored'}], resolution:'Fixed vacuum leak at PCV hose', status:'Resolved'}));
    let t = await ask(p, 'history KJA-123-AB'); if(!t.includes('P0171') || !t.includes('vacuum leak')) throw new Error(t);
    t = await ask(p, 'P0171'); if(!t.includes('Fixed before here') || !t.includes('PCV hose')) throw new Error(t);
  });
  await step('action: new report with codes', async () => {
    const btns = await p.$$('.bub.bot:last-child [data-bact]'); await btns[btns.length - 1].click(); await p.waitForTimeout(600);
    const t = await p.textContent('#view-tech'); if(!t.includes('DIAGNOSIS REPORT') || !t.includes('P0171')) throw new Error(t.slice(0, 300));
    await p.click('#dgBack'); await p.waitForTimeout(300);
  });
  await step('unknown question → search links; chat survives reload', async () => {
    const t = await ask(p, 'car jerks when shifting from 2nd to 3rd'); if(!t.includes('YouTube') || !t.includes('Google')) throw new Error(t);
    await p.reload(); await p.waitForTimeout(800); const n = await p.$$eval('.bub', x => x.length); if(n < 10) throw new Error('chat lost ' + n);
  });
  await p.screenshot({path:__dirname + '/shots/bot-free.png', fullPage:true});
  // ---------- team database + AI (plug-ins faked)
  const A = await mk(); let aiBody = null, aiMode = 'ok';
  await A.route('**/functions/v1/tech-assistant', async route => { const b = JSON.parse(route.request().postData());
    if(aiMode === 'missing') return route.fulfill({status:404, contentType:'application/json', body:'{"message":"not deployed"}'});
    if(b.ping) return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, ready:true, model:'claude-sonnet-5-5'})});
    aiBody = b; route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, text:'### Likely causes\n- **Vacuum leak** at the PCV hose (fixed before here)\n- Dirty MAF sensor\n\nNext step: smoke-test the intake.', sources:[{url:'https://www.youtube.com/watch?v=abc', title:'P0171 Camry fix'}], tools:['workshop_history'], usage:{model:'claude-sonnet-5-5', usd:0.03}})}); });
  await A.route('**/functions/v1/tech-lookup', route => { const b = JSON.parse(route.request().postData());
    const r = b.action === 'models' ? {ok:true, models:[{name:'Highlander', url:'https://lemon-manuals.la/Toyota/2015/Highlander/'}, {name:'Highlander Limited AWD', url:'https://lemon-manuals.la/Toyota/2015/Highlander%20Limited%20AWD/'}, {name:'Camry LE', url:'https://lemon-manuals.la/Toyota/2015/Camry%20LE/'}]}
      : {ok:true, headers:['Fluid Type', 'Metric'], rows:[['Engine oil', '5.7 L'], ['Engine coolant', '9.5 L']], url:'https://lemon-manuals.la/Toyota/2015/Highlander/Repair%20and%20Diagnosis/Quick%20Lookups/Fluids/'};
    route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(r)}); });
  await step('sign in to team database', async () => {
    await A.evaluate(() => showTab('sync')); await A.waitForTimeout(300); await A.fill('#rfCfgUrl', DB); await A.fill('#rfCfgKey', 'x'.repeat(40)); await A.click('#rfConnectTeam'); await A.waitForTimeout(700);
    await A.click('#rfLoginToggle'); await A.fill('#rfLoginName', 'Boss'); await A.fill('#rfLoginEmail', 'b@x.com'); await A.fill('#rfLoginPw', 'secret123'); await A.click('#rfLoginGo'); await A.waitForTimeout(1500);
    await A.evaluate(() => showTab('tech')); await A.waitForTimeout(400); if(!(await A.$('#botAi'))) throw new Error('no AI switch');
  });
  await step('AI answer with photo: markdown, sources, AI label, report button', async () => {
    await A.setInputFiles('#botImg', __dirname + '/fixtures/aligner.jpg'); await A.waitForTimeout(800);
    const t = await ask(A, 'Rough idle and P0171 on 2012 Toyota Camry LE after new air filter', 900);
    if(!t.includes('Likely causes') || !t.includes('AI') || !t.includes('P0171 Camry fix')) throw new Error(t);
    if(!(await A.$('.bub.bot b')) || !(await A.$('.bub.bot li'))) throw new Error('markdown');
    if(!aiBody || aiBody.messages.slice(-1)[0].images.length !== 1 || aiBody.vehicle.make !== 'Toyota') throw new Error(JSON.stringify(aiBody).slice(0, 300));
  });
  await step('AI not installed → free answer with a note', async () => {
    aiMode = 'missing'; const t = await ask(A, 'P0300 2012 Toyota Camry', 900); if(!/not set up|free answer/i.test(t) || !t.includes('misfire')) throw new Error(t);
  });
  await step('free bot (AI off): no figures from LEMON, points to the Technical Centre', async () => {
    await A.uncheck('#botAi'); await A.waitForTimeout(300);
    const t = await ask(A, 'coolant capacity 2015 Toyota Highlander', 900); if(!/no saved figures/.test(t) || /9\.5 L|5\.7 L/.test(t)) throw new Error(t);
    await A.click('.bub.bot:last-child [data-bact$=":0"]'); await A.waitForTimeout(500); if(await A.inputValue('#rfTC #tc_make') !== 'Toyota') throw new Error('Technical Centre not opened for the car'); await A.click('#rfTC [data-a="close"]');
  });
  await A.screenshot({path:__dirname + '/shots/bot-ai.png', fullPage:true});
  await step('plug-ins page: AI card ready', async () => { aiMode = 'ok'; await A.evaluate(() => showTab('plugins')); await A.waitForTimeout(900); const t = await A.textContent('#plAiCard'); if(!t.includes('ready')) throw new Error(t.slice(0, 200)); });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); mock.srv.close();
})();
