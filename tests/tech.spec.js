const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
const IMG = __dirname + '/fixtures/aligner.jpg';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  const mk = async (url, start) => { const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true}); await ctx.route('https://ai.robotikfix.com/**', r => r.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*'}, contentType:'application/json', body:'{}'}));   // never the live server

    await ctx.addInitScript(s => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start', s); }, start || 'doc');
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json/i.test(m.text())) errors.push('console: ' + m.text()); }); p.on('dialog', d => d.accept());
    await p.goto(url); await p.waitForTimeout(800); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(300); };
  const p = await mk(APP);
  await step('OBD parsers: CAN / older protocols / multi-frame / VIN', async () => {
    const r = await p.evaluate(() => ({
      can:RF.parseDtcResponse('43 02 01 33 04 20\r\r>', '43', true),
      canMulti:RF.parseDtcResponse('00A\r0: 43 04 01 71 01 72\r1: 04 20 C0 35 00 00\r\r>', '43', true),
      none:RF.parseDtcResponse('43 00\r>', '43', true),
      iso:RF.parseDtcResponse('43 01 33 04 20 00 00\r43 01 71 00 00 00 00\r>', '43', false),
      nodata:RF.parseDtcResponse('NO DATA\r>', '47', true),
      u:RF.parseDtcResponse('47 01 C1 00\r>', '47', true),
      vin:RF.parseVin('014\r0: 49 02 01 31 4E 34\r1: 41 4C 33 41 50 37 44\r2: 43 31 39 39 35 38 33\r>'),
      info:[RF.dtcInfo('P0420').desc, RF.dtcInfo('P1349').maker, RF.dtcInfo('U0100').generic],
      text:RF.codesIn('Fault codes: p0300, P0301 and B1234; not X0420')}));
    const ok = JSON.stringify(r.can) === '["P0133","P0420"]' && JSON.stringify(r.canMulti) === '["P0171","P0172","P0420","U0035"]' && !r.none.length && JSON.stringify(r.iso) === '["P0133","P0420","P0171"]' && !r.nodata.length && r.u[0] === 'U0100' && r.vin === '1N4AL3AP7DC199583' && /Catalyst/.test(r.info[0]) && r.info[1] && r.info[2] && r.text.join() === 'P0300,P0301,B1234';
    if(!ok) throw new Error(JSON.stringify(r));
  });
  await step('asset photos: 3 max, thumbnail in register', async () => {
    await p.evaluate(() => { RF.Store.put('tool', {id:'a1', name:'Hunter aligner', assetType:'Workshop equipment', value:6000000, bought:'2024-01-15'}); showTab('assets'); }); await p.waitForTimeout(400);
    await c(p, '[data-ad="a1"]'); await p.waitForTimeout(500);
    for(let i = 0; i < 3; i++){ await p.setInputFiles('#apIn', IMG); await p.waitForTimeout(1200); }
    const n = await p.$$eval('#adPhotos .th img', x => x.length); if(n !== 3) throw new Error('photos ' + n);
    if(await p.$('#apIn')) throw new Error('4th slot offered');
    await p.evaluate(() => document.getElementById('rfModal').classList.remove('on')); await p.evaluate(() => showTab('assets')); await p.waitForTimeout(500);
    if(!(await p.$('img.rf-athumb'))) throw new Error('no thumbnail');
    await p.reload(); await p.waitForTimeout(800); await p.evaluate(() => showTab('assets')); await c(p, '[data-ad="a1"]'); await p.waitForTimeout(700);
    if(await p.$$eval('#adPhotos .th img', x => x.length) !== 3) throw new Error('photos lost after reload');
  });
  await p.evaluate(() => document.getElementById('rfModal').classList.remove('on'));
  await step('diagnosis report: PDF upload finds codes, links, fluids links, save', async () => {
    await p.evaluate(() => { showTab('home'); }); await p.waitForTimeout(300); await p.click('.rf-tile:has-text("Technical Support")'); await p.waitForTimeout(400); await c(p, '[data-tseg=reports]');
    await c(p, '#tdNew'); await p.fill('[data-df=vehReg]', 'KJA 123 AB'); await p.fill('[data-df=make]', 'Toyota'); await p.dispatchEvent('[data-df=make]', 'change'); await p.waitForTimeout(300);
    await p.fill('[data-df=year]', '2012'); await p.dispatchEvent('[data-df=year]', 'change'); await p.waitForTimeout(300); await p.fill('[data-df=model]', 'Camry LE');
    await p.setInputFiles('#dgFile', __dirname + '/fixtures/scan_report.pdf'); await p.waitForTimeout(1200);
    let t = await p.textContent('#view-tech'); { const tt = t.replace(/\s+/g, ' '); if(!/Codes found in the report: (P0420 P0171|P0171 P0420)/.test(tt)) throw new Error(tt.slice(tt.indexOf('Codes found'), tt.indexOf('Codes found') + 200)); }
    await c(p, '#dgAddFound'); t = await p.textContent('#view-tech'); if(!t.includes('P0420') || !(await p.$('a[href*="youtube.com/results"][href*="P0420"]'))) throw new Error('links');
    const yt = await p.getAttribute('a[href*="youtube.com/results"]', 'href'); if(!/Toyota/.test(decodeURIComponent(yt)) || !/Camry/.test(decodeURIComponent(yt))) throw new Error(yt);
    if(!(await p.$('a[href="https://lemon-manuals.la/Toyota/2012/"]'))) throw new Error('lemon year link');
    await p.fill('[data-df=lemonUrl]', 'https://lemon-manuals.la/Toyota/2012/Camry%20LE/'); await p.dispatchEvent('[data-df=lemonUrl]', 'change'); await p.waitForTimeout(300);
    if(!(await p.$('a[href="https://lemon-manuals.la/Toyota/2012/Camry%20LE/Repair%20and%20Diagnosis/Quick%20Lookups/Fluids/"]'))) throw new Error('fluids link');
    await p.fill('[data-df=resolution]', 'Replaced front O2 sensor and catalytic converter'); await p.selectOption('[data-df=status]', 'Resolved'); await c(p, '#dgSave');
    const d = await p.evaluate(() => RF.Store.list('diag')[0]); if(d.codes.length !== 2 || d.fileCount !== 1 || d.status !== 'Resolved') throw new Error(JSON.stringify(d).slice(0, 300));
    const vs = await p.evaluate(() => RF.Store.list('vehspec').length); if(vs !== 1) throw new Error('vehspec ' + vs);
  });
  await p.screenshot({path:__dirname + '/shots/tech-diag.png', fullPage:true});
  await step('next time: "fixed before" shown for the same code; code lookup', async () => {
    await c(p, '#dgBack'); await c(p, '#tdNew'); await p.fill('#dgCodeIn', 'P0420 P1349'); await c(p, '#dgCodeAdd');
    let t = await p.textContent('#view-tech'); if(!t.includes('Fixed before in your workshop') || !t.includes('catalytic converter') || !t.includes('manufacturer-specific')) throw new Error(t.slice(0, 800));
    await c(p, '#dgBack'); await c(p, '[data-tseg=codes]'); await p.fill('#lkIn', 'U0100'); await c(p, '#lkGo'); t = await p.textContent('#view-tech'); if(!t.includes('Lost communication with ECM')) throw new Error(t.slice(0, 300));
  });
  await step('print diagnosis report', async () => { let html = ''; await p.exposeFunction('__cap', h => html = h); await p.evaluate(() => { window.open = () => { let b = ''; return {document:{write:s => b += s, close:() => window.__cap(b)}}; }; });
    await c(p, '[data-tseg=reports]'); await c(p, '[data-td]'); await p.waitForTimeout(500); await c(p, '#dgPrint'); await p.waitForTimeout(300); if(!html.includes('P0420') || !html.includes('Diagnosis report')) throw new Error('print'); });
  await step('diagnosis → job card findings', async () => { await c(p, '#dgToJob'); await p.waitForTimeout(400); if(await p.isVisible('#confirmOk')) await c(p, '#confirmOk'); await p.waitForTimeout(800);
    const o = await p.inputValue('#jcObservations'); if(!o.includes('P0420')) throw new Error(o); });
  // cloud: in-app manual lookup through the plug-in (plug-in faked)
  const A = await mk(APP);
  let lemonCalls = 0;
  await A.route('**/functions/v1/tech-lookup', async route => { const b = JSON.parse(route.request().postData());
    lemonCalls++; const r = b.action === 'models' ? {ok:true, models:[{name:'Camry LE', url:'https://lemon-manuals.la/Toyota/2012/Camry%20LE/'}]} : b.action === 'fluids' ? {ok:true, headers:['Fluid Type', 'Metric', 'Fluid Spec'], rows:[['Engine oil', '4.44 L', 'SAE 0W-20'], ['ATF', '6.52 L', 'Toyota WS']], url:'https://lemon-manuals.la/x'} : {ok:true, found:[{code:'P0420', desc:'Catalyst System Efficiency Below Threshold (Bank 1)', url:'https://lemon-manuals.la/P0420/'}], missing:[]};
    route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(r)}); });
  await step('team database: saved fluids are shown, LEMON is never read automatically', async () => {
    await c(A, '#tabSyncBtn'); await A.fill('#rfCfgUrl', DB); await A.fill('#rfCfgKey', 'x'.repeat(40)); await c(A, '#rfConnectTeam'); await A.waitForTimeout(500);
    await c(A, '#rfLoginToggle'); await A.fill('#rfLoginName', 'Boss'); await A.fill('#rfLoginEmail', 'b@x.com'); await A.fill('#rfLoginPw', 'secret123'); await c(A, '#rfLoginGo'); await A.waitForTimeout(1500);
    await A.evaluate(() => showTab('tech')); await A.waitForTimeout(300); await c(A, '[data-tseg=fluids]'); await A.fill('#flMake', 'Toyota'); await A.fill('#flYear', '2012'); await A.dispatchEvent('#flYear', 'change'); await A.waitForTimeout(200);
    if(await A.$('#flModels') || await A.$('#flGet')) throw new Error('the automatic LEMON buttons are still there'); let t = await A.textContent('#view-tech'); if(!/not a Robotik partner/.test(t)) throw new Error('LEMON is not named as an outside website');
    await A.evaluate(() => RF.Store.put('vehspec', {make:'Toyota', year:'2012', model:'Camry LE', lemonUrl:'https://lemon-manuals.la/Toyota/2012/Camry%20LE/', fluids:{headers:['Fluid Type', 'Metric'], rows:[['Engine oil', '4.44 L']]}})); await A.fill('#flModel', 'Camry LE'); await A.dispatchEvent('#flModel', 'change');
    await c(A, '#flSave'); await A.waitForTimeout(300);
    await A.evaluate(() => { RF.Store.put('diag', {id:'dz', date:'2026-11-08', make:'Toyota', year:'2012', model:'Camry LE', lemonUrl:'https://lemon-manuals.la/Toyota/2012/Camry%20LE/', codes:[{code:'P0420', status:'Stored'}], status:'Open'}); });
    await c(A, '[data-tseg=reports]'); await c(A, '[data-td="dz"]'); await A.waitForTimeout(700);
    t = await A.textContent('#view-tech'); if(!t.includes('Engine oil')) throw new Error('saved fluids not shown in report');
    await c(A, '#dgManual'); await A.waitForTimeout(500); if(!/P0420/.test(await A.textContent('#rfTC'))) throw new Error('the Technical Centre did not open with the code'); await A.click('#rfTC [data-a="close"]'); if(lemonCalls) throw new Error('LEMON was read ' + lemonCalls + ' times');
  });
  await A.screenshot({path:__dirname + '/shots/tech-cloud.png', fullPage:true});
  // partner
  const P = await mk('http://localhost:8080/partner/index.html', 'home');
  await step('partner app has Technical Support', async () => { const n = await P.$$eval('.rf-tile .lb', x => x.map(e => e.textContent)); if(!n.includes('Technical Support')) throw new Error(JSON.stringify(n)); await P.evaluate(() => showTab('tech')); await P.waitForTimeout(400); if(!(await P.textContent('#view-tech')).includes('TECHNICAL ASSISTANT')) throw new Error('view'); });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); mock.srv.close();
})();
