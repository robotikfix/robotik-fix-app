const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://pispfmbqjxewonqswcmr.supabase.co';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  // route the real Robotik Supabase address to the local mock
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    await p.goto(url); await p.waitForTimeout(900); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };

  // ---- Robotik Fix (HQ) signs in and publishes trade prices
  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await step('HQ connects (real URL routed to mock) as admin', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun Osokoya'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret1'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    if(await R.isVisible('#rfLogin')) throw new Error('login visible');
    const h = await R.textContent('#syncStatus'); if(!/admin/.test(h)) throw new Error(h);
    const tabs = await R.$$eval('.tabs button', b => b.map(x => x.textContent).join('|')); if(!tabs.includes('Partners')) throw new Error(tabs);
  });
  await step('HQ default branding unchanged', async () => {
    const n = await R.textContent('#companyNameDisplay'); if(n !== 'ROBOTIK FIX AUTOMOBILE SERVICES') throw new Error(n);
    const o = await R.$$eval('#companySelect option', x => x.length); if(o !== 2) throw new Error('companies ' + o);
  });
  await step('HQ publishes trade prices', async () => {
    await c(R, '#rfTab_partners'); await R.waitForTimeout(500); await c(R, '[data-seg=partners][data-k=prices]'); await R.waitForTimeout(600);
    await R.fill('[data-tp="2"]', '3000'); await c(R, '#tpSave'); await R.waitForTimeout(400);
    const v = mock.pub.get('trade_prices'); if(!v || v.value.length < 5 || v.value[0].price !== 7000) throw new Error(JSON.stringify(v));
  });
  await R.screenshot({path:__dirname + '/shots/p-hq-prices.png'});
  await step('HQ invite link', async () => {
    await c(R, '[data-seg=partners][data-k=invite]'); await R.waitForTimeout(200);
    await c(R, '#pInvWa'); const u = await R.evaluate(() => decodeURIComponent(window.__opened.pop() || '')); if(!u.includes('robotik-fix-app/partner/')) throw new Error(u);
  });

  // ---- Partner garage
  const P = await mk('http://localhost:8080/partner/index.html', 'PARTNER');
  await step('partner first run → My Business; simple tabs; no Robotik data', async () => {
    const tabs = await P.$$eval('.tabs button', b => b.filter(x => x.offsetParent).map(x => x.textContent).join('|')); if(tabs.replace(/[🏠📦📈👥] /g, '') !== 'Home|Executive|Document|Quick Invoice|Records|Stock|Workshop|Money|Send to Robotik Fix|Setup|People & payroll') throw new Error(tabs);
    if(!(await P.isVisible('#rfBSave'))) throw new Error('my business not shown');
    const st = await P.evaluate(() => [RF.mode, RF.Store.list('doc').length, Object.keys(localStorage).filter(k => k.startsWith('partner:')).length]); if(st[0] !== 'local' || st[1] !== 0 || st[2] < 1) throw new Error(JSON.stringify(st));
  });
  await P.screenshot({path:__dirname + '/shots/p-partner-welcome.png'});
  await step('partner saves business + logo', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await P.setInputFiles('#rfBLogo', {name:'l.png', mimeType:'image/png', buffer:png}); await P.waitForTimeout(400);
    await P.fill('#rfBShort', 'Mama Tunde Motors'); await P.fill('#rfB1Name', 'MAMA TUNDE MOTORS NIG. LTD'); await P.fill('#rfB1Addr', '12 Mechanic Village, Ikate, Lekki'); await P.fill('#rfB1Tel', '08055556666');
    await P.fill('#rfB1Bank', 'GTBank'); await P.fill('#rfB1AcNo', '0123456789'); await P.fill('#rfB1AcName', 'Mama Tunde Motors');
    await c(P, '#rfBSave'); await P.waitForTimeout(300);
    await c(P, '#tabDocBtn'); const n = await P.textContent('#companyNameDisplay'); if(n !== 'MAMA TUNDE MOTORS NIG. LTD') throw new Error(n);
    const bank = await P.inputValue('#bankAcctNo'); if(bank !== '0123456789') throw new Error(bank);
    const h1 = await P.$eval('#syncStatus', e => e.parentNode.textContent); if(!/MAMA TUNDE MOTORS/.test(h1) || !/Powered by Robotik Fix/.test(h1)) throw new Error(h1);
  });
  await P.screenshot({path:__dirname + '/shots/p-partner-doc.png'});
  await step('partner quick invoice shows partner brand + powered by', async () => {
    await c(P, '#rfTab_quick'); await c(P, '[data-qnew=tyre]');
    await P.fill('#qCust', 'Mr Bayo'); const row = P.locator('#qLines tbody tr').nth(6); await row.locator('.qq').fill('4'); await row.locator('.qp').fill('1500');
    let html = ''; await P.exposeFunction('__cap2', h => html = h); await P.evaluate(() => { window.open = () => { let b = ''; return {document:{write:s => b += s, close:() => window.__cap2(b)}}; }; });
    await c(P, '#qPrint'); await P.waitForTimeout(500);
    if(!html.includes('MAMA TUNDE MOTORS NIG. LTD') || !html.includes('Powered by Robotik Fix') || html.includes('ROBOTIK FIX AUTOMOBILE')) throw new Error('print brand wrong');
    const notes = await P.evaluate(() => RF.Store.list('doc')[0].notes); if(/Robotik/.test(notes)) throw new Error(notes);
    const pv = await ctx.newPage(); await pv.setViewportSize({width:794, height:1000}); await pv.setContent(html.replace(/<script>[\s\S]*?<\/script>/, '')); await pv.screenshot({path:__dirname + '/shots/p-partner-print.png', fullPage:true}); await pv.close();
  });
  await step('partner sends brake order → reaches HQ + WhatsApp', async () => {
    await P.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {}; }; });
    await c(P, '#rfTab_send'); await P.waitForTimeout(500);
    const prices = await P.textContent('#sPrices'); if(!prices.includes('7,000') || !prices.includes('3,000')) throw new Error('prices ' + prices);
    await P.fill('#sQty', '2'); await P.fill('#sVeh', 'Camry KJA 123 AB, Corolla LSD 9 XY'); await P.fill('#sContact', 'Mr Sunday'); await P.fill('#sNotes', 'Need by Friday');
    await c(P, '#sSend'); await P.waitForTimeout(800);
    if(mock.porders.length !== 1 || mock.porders[0].garage !== 'Mama Tunde Motors' || mock.porders[0].data.qty !== 2 || !mock.porders[0].data.pickup) throw new Error(JSON.stringify(mock.porders));
    const u = await P.evaluate(() => decodeURIComponent(window.__opened[0] || '')); if(!u.includes('wa.me/2348032516258') || !u.includes('PARTNER ORDER')) throw new Error(u);
    const t = await P.textContent('#view-send'); if(!t.includes('Received by Robotik Fix') || !t.includes('PO-')) throw new Error('history ' + t.slice(-300));
  });
  await P.screenshot({path:__dirname + '/shots/p-partner-send.png', fullPage:true});
  await step('partner offline order kept & resend works', async () => {
    mock.setOffline(true); await P.selectOption('#sSvc', 'align'); await P.waitForTimeout(300);
    await P.fill('#sCust', 'Mrs Ade'); await P.fill('#sCustPh', '08011112222'); await P.fill('#sQty', '1'); await c(P, '#sSend'); await P.waitForTimeout(600);
    if(mock.porders.length !== 1) throw new Error('should not deliver');
    mock.setOffline(false); await c(P, '[data-resend51]'); await P.waitForTimeout(600);
    if(mock.porders.length !== 2 || mock.porders[0].data.service !== 'align') throw new Error('resend failed');
  });
  await step('partner cannot read HQ orders', async () => {
    const r = await P.evaluate(async () => { const x = await fetch('https://pispfmbqjxewonqswcmr.supabase.co/rest/v1/rf_partner_orders?select=*', {headers:{apikey:'sb_publishable_x'}}); return x.json(); });
    if(r.length) throw new Error('leak');
  });
  await step('HQ app data untouched by partner', async () => {
    const n = await R.evaluate(() => RF.Store.setting().brand); if(n) throw new Error('HQ brand changed');
  });

  // ---- HQ handles the orders
  await step('HQ sees orders, accepts, invoices brake order in one tap', async () => {
    await R.bringToFront(); await c(R, '#rfTab_partners'); await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(800);
    const t = await R.textContent('#view-partners'); if(!t.includes('Mama Tunde Motors') || !t.includes('Brake disc resurfacing')) throw new Error(t.slice(0, 300));
    const brake = R.locator('#view-partners .rf-row', {hasText:'Brake disc'}); await brake.locator('[data-pinv]').click(); await R.waitForTimeout(800);
    if(await R.inputValue('#qCust') !== 'MAMA TUNDE MOTORS NIG. LTD') throw new Error('cust ' + await R.inputValue('#qCust'));
    if(await R.inputValue('#qContact') !== 'Mr Sunday') throw new Error('contact');
    const q = await R.locator('#qLines tbody tr').first().locator('.qq').inputValue(); if(q !== '2') throw new Error('qty ' + q);
    if(mock.porders.find(o => o.data.service === 'brake').status !== 'accepted') throw new Error('status');
    await R.evaluate(() => document.getElementById('qSave').click()); await R.waitForTimeout(800);
    const d = await R.evaluate(() => RF.Store.list('doc').find(x => x.partner)); if(!d || d.grand !== 16000) throw new Error(JSON.stringify(d && [d.grand, d.partner]));
  });
  await R.screenshot({path:__dirname + '/shots/p-hq-invoice.png'});
  await step('HQ referral → tyre invoice for the customer', async () => {
    await c(R, '#rfTab_partners'); await R.waitForTimeout(800);
    await R.locator('#view-partners .rf-row', {hasText:'alignment'}).locator('[data-pinv]').click(); await R.waitForTimeout(800);
    if(await R.inputValue('#qCust') !== 'Mrs Ade') throw new Error('cust'); const n = await R.inputValue('#qNotes'); if(!n.startsWith('Referred by Mama Tunde Motors')) throw new Error(n);
  });
  await step('HQ garages summary', async () => {
    await c(R, '#rfTab_partners'); await R.waitForTimeout(500); await c(R, '[data-seg=partners][data-k=garages]'); await R.waitForTimeout(700);
    const t = await R.textContent('#view-partners'); if(!t.includes('Mama Tunde Motors') || !t.includes('16,000')) throw new Error(t.slice(0, 400));
  });
  await R.screenshot({path:__dirname + '/shots/p-hq-garages.png'});
  await step('HQ order status flow', async () => {
    await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(700);
    await R.locator('#view-partners .rf-row', {hasText:'Brake disc'}).locator('[data-pn][data-to="picked up"]').click(); await R.waitForTimeout(500);
    if(mock.porders.find(o => o.data.service === 'brake').status !== 'picked up') throw new Error('not updated');
  });
  await R.screenshot({path:__dirname + '/shots/p-hq-orders.png', fullPage:true});
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
