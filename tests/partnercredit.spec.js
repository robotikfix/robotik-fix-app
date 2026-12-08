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


  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await R.evaluate(() => { window.__ask = []; window.askConfirm = m => { window.__ask.push(m); return Promise.resolve(window.__askAnswer !== false); }; });
  await step('HQ admin signs in', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret1'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    if(await R.isVisible('#rfLogin')) throw new Error('login');
  });
  await step('old price list is upgraded to car / SUV / armoured / combo rows, drums per pair', async () => {
    // a price list saved by an older version
    mock.pub.set('trade_prices', {key:'trade_prices', value:[{name:'Brake disc resurfacing — Car (saloon / hatchback)', unit:'per pair', price:7000}, {name:'Drum resurfacing', unit:'per drum', price:4000},
      {name:'Tyre de-mounting & mounting', unit:'per tyre', price:1500}, {name:'Tyre rotation', unit:'per vehicle', price:3000}, {name:'3D wheel alignment (referred customer)', unit:'per vehicle', price:15000},
      {name:'Wheel balancing (referred customer)', unit:'per wheel', price:2000}, {name:'My own extra line', unit:'each', price:500}], updated_at:new Date().toISOString()});
    await c(R, '#rfTab_partners'); await R.waitForTimeout(400); await c(R, '[data-seg=partners][data-k=prices]'); await R.waitForTimeout(900);
    const rows = await R.$$eval('#tpBox [data-tn]', t => t.map(n => { const i = n.dataset.tn, q = a => document.querySelector(`#tpBox [${a}="${i}"]`); return [n.value, q('data-tu').value, q('data-tp').value]; }));
    const get = n => rows.find(r => r[0] === n);
    const need = {'Tyre de-mounting & mounting — Car (saloon / hatchback)':'1500', 'Tyre de-mounting & mounting — SUV / 4x4 / pickup':'', 'Tyre de-mounting & mounting — Armoured vehicle':'',
      'Tyre rotation — Car (saloon / hatchback)':'3000', 'Tyre rotation — SUV / 4x4 / pickup':'', 'Wheel balancing — Car (saloon / hatchback)':'2000', 'Wheel balancing — Armoured vehicle':'',
      '3D wheel alignment — Car (saloon / hatchback)':'15000', '3D wheel alignment — SUV / 4x4 / pickup':'', '3D wheel alignment — Armoured vehicle':'',
      'Combo: tyre mounting, balancing & 3D alignment — Car (saloon / hatchback)':'', 'Combo: tyre mounting, balancing & 3D alignment — SUV / 4x4 / pickup':'', 'Combo: tyre mounting, balancing & 3D alignment — Armoured vehicle':''};
    for(const [n, pr] of Object.entries(need)){ const r = get(n); if(!r) throw new Error('missing row ' + n); if(r[2] !== pr) throw new Error(n + ' price ' + r[2]); }
    if(get('Tyre rotation — Armoured vehicle')) throw new Error('armoured rotation should not exist');
    for(const old of ['Tyre de-mounting & mounting', 'Tyre rotation', '3D wheel alignment (referred customer)', 'Wheel balancing (referred customer)']) if(get(old)) throw new Error('old row kept: ' + old);
    const drum = get('Drum resurfacing'); if(!drum || drum[1] !== 'per pair' || drum[2] !== '4000') throw new Error('drum ' + drum);
    if(!get('My own extra line')) throw new Error('own line lost');
    // fill the armoured combo + SUV rotation, publish
    const idx = n => rows.findIndex(r => r[0] === n);
    await R.fill(`[data-tp="${idx('Combo: tyre mounting, balancing & 3D alignment — Armoured vehicle')}"]`, '60000');
    await R.fill(`[data-tp="${idx('Tyre rotation — SUV / 4x4 / pickup')}"]`, '4000');
    await R.fill(`[data-tp="${idx('Drum resurfacing')}"]`, '8000');
    await R.screenshot({path:__dirname + '/shots/pc-prices.png', fullPage:true});
    await c(R, '#tpSave'); await R.waitForTimeout(500);
    const v = mock.pub.get('trade_prices').value; if(!v.some(p => p.name === 'Combo: tyre mounting, balancing & 3D alignment — Armoured vehicle' && p.price === 60000)) throw new Error('not published');
  });
  const P = await mk('http://localhost:8080/partner/index.html', 'PARTNER');
  await step('partner order form: vehicle types per service, drums in pairs', async () => {
    await P.fill('#rfBShort', 'Mama Tunde Motors'); await P.fill('#rfB1Name', 'MAMA TUNDE MOTORS NIG. LTD'); await P.fill('#rfB1Tel', '08055556666'); await c(P, '#rfBSave');
    await c(P, '#rfTab_send'); await P.waitForTimeout(600);
    const svcs = await P.$$eval('#sSvc option', o => o.map(x => x.value)); for(const s of ['drum', 'mount', 'rotate', 'balance', 'align', 'combo']) if(!svcs.includes(s)) throw new Error('no service ' + s);
    const cls = async s => { await P.selectOption('#sSvc', s); await P.waitForTimeout(300); return P.$$eval('#sClass option', o => o.map(x => x.textContent)); };
    if((await cls('combo')).join('|') !== 'Car (saloon / hatchback)|SUV / 4x4 / pickup|Armoured vehicle') throw new Error('combo classes');
    if((await cls('rotate')).join('|') !== 'Car (saloon / hatchback)|SUV / 4x4 / pickup') throw new Error('rotation classes');
    if((await cls('mount')).length !== 3 || (await cls('balance')).length !== 3 || (await cls('align')).length !== 3) throw new Error('classes');
    await P.selectOption('#sSvc', 'drum'); await P.waitForTimeout(300); if(!/Number of pairs/.test(await P.textContent('#view-send'))) throw new Error('drum label');
    const prices = await P.textContent('#sPrices'); if(!/Combo: tyre mounting, balancing & 3D alignment — Armoured vehicle/.test(prices) || !/per pair/.test(prices)) throw new Error('prices: ' + prices.slice(0, 300));
    // send a combo for an armoured vehicle (no customer: the garage is billed)
    await P.selectOption('#sSvc', 'combo'); await P.waitForTimeout(300); await P.selectOption('#sClass', 'Armoured vehicle'); await P.fill('#sQty', '1'); await P.fill('#sVeh', 'Land Cruiser B6 LND 777 AA'); await P.fill('#sContact', 'Mr Sunday');
    await c(P, '#sSend'); await P.waitForTimeout(800);
    const o = mock.porders[0]; if(!o || o.data.service !== 'combo' || o.data.vclass !== 'Armoured vehicle') throw new Error(JSON.stringify(o && o.data));
    await P.screenshot({path:__dirname + '/shots/pc-partner-form.png', fullPage:true});
  });
  await step('admin gives the garage credit: limit + days', async () => {
    await R.bringToFront(); await c(R, '[data-seg=partners][data-k=garages]'); await R.waitForTimeout(900);
    await c(R, '[data-pcr="Mama Tunde Motors"]'); await R.waitForTimeout(300);
    await R.fill('#rfF_1', '50000'); await R.selectOption('#rfF_2', '30'); await R.fill('#rfF_3', 'Agreed with Mr Sunday'); await c(R, '#rfMs'); await R.waitForTimeout(600);
    const t = await R.textContent('#view-partners'); if(!/limit\s*₦50,000\.00/.test(t) || !/30 days/.test(t) || !/credit OK/.test(t)) throw new Error(t.slice(0, 500));
  });
  await step('invoice from the order: armoured combo price + credit terms + due date', async () => {
    await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(800);
    const row = R.locator('#view-partners .rf-row', {hasText:'Combo'}); if(!(await row.textContent()).includes('credit OK')) throw new Error('no credit badge on order');
    await row.locator('[data-pinv]').click(); await R.waitForTimeout(900);
    const first = R.locator('#qLines tbody tr').first(); const desc = await first.locator('.qd').inputValue(), qty = await first.locator('.qq').inputValue(), pr = await first.locator('.qp').inputValue();
    if(desc !== 'Combo: tyre mounting, balancing & 3D alignment — Armoured vehicle' || qty !== '1' || pr !== '60000') throw new Error([desc, qty, pr].join(' | '));
    if(await R.inputValue('#qCust') !== 'MAMA TUNDE MOTORS NIG. LTD') throw new Error('billed to ' + await R.inputValue('#qCust'));
    const notes = await R.inputValue('#qNotes'); if(!/Credit terms: payment due within 30 days, by /.test(notes)) throw new Error(notes);
    await R.evaluate(() => document.getElementById('qSave').click()); await R.waitForTimeout(900);
    const d = await R.evaluate(() => RF.Store.list('doc').find(x => x.partner === 'Mama Tunde Motors')); if(!d || !d.dueDate || Number(d.grand) < 60000) throw new Error(JSON.stringify(d && [d.dueDate, d.grand]));
  });
  await step('over the limit → badge + warning before the next invoice (admin can stop)', async () => {
    await c(R, '#rfTab_partners'); await c(R, '[data-seg=partners][data-k=garages]'); await R.waitForTimeout(900);
    const t = await R.textContent('#view-partners'); if(!/over credit limit/.test(t)) throw new Error(t.slice(0, 400));
    await R.screenshot({path:__dirname + '/shots/pc-garages.png', fullPage:true});
    await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(800);
    await R.evaluate(() => { window.__askAnswer = false; window.__ask = []; });
    await R.locator('#view-partners .rf-row', {hasText:'Combo'}).locator('[data-pinv]').click(); await R.waitForTimeout(700);
    const m = await R.evaluate(() => window.__ask.join(' ')); if(!/above its credit limit of ₦50,000/.test(m)) throw new Error('no warning: ' + m);
    if(await R.isVisible('#view-quick')) throw new Error('invoice opened although admin said no');
    await R.evaluate(() => { window.__askAnswer = true; });
  });
  await step('unpaid past the due date → overdue', async () => {
    await R.evaluate(() => { const d = RF.Store.list('doc').find(x => x.partner === 'Mama Tunde Motors'); RF.Store.put('doc', Object.assign({}, d, {date:'2026-09-01', dueDate:'2026-10-01'})); }); await R.waitForTimeout(600);
    await c(R, '#rfTab_partners'); await c(R, '[data-seg=partners][data-k=garages]'); await R.waitForTimeout(900);
    const t = await R.textContent('#view-partners'); if(!/overdue/.test(t) || !/since 1 Oct 2026/.test(t)) throw new Error(t.slice(0, 500));
  });
  await step('technician / cashier cannot open the credit editor', async () => {
    const cls = await R.$eval('[data-pcr]', b => b.className); if(!/need-admin/.test(cls)) throw new Error(cls);
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
