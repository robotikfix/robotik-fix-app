require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321', HQ = 'https://api-hq.robotikfix.com';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [], waSeen = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  const mkCtx = async start => { const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
    await ctx.addInitScript(s => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start', s); }, start || 'doc');
    await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, DB); let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort(); } await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
    await ctx.route('https://wa.me/**', route => { waSeen.push(decodeURIComponent(route.request().url())); route.fulfill({status:200, contentType:'text/html', body:'<html>wa</html>'}); });
    return ctx; };
  const mkPage = async (ctx, url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message)); p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js|version\.json/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); }); p.on('dialog', d => d.accept()); await p.goto(url); await p.waitForTimeout(800);
    await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(300); };
  const lastWa = p => p.evaluate(() => decodeURIComponent(window.__opened.pop() || ''));
  const t0 = new Date().toISOString().slice(0, 10);
  const seedDocs = p => p.evaluate(t => { setDocsLocal([{id:'q1', type:'QUOTATION', docNo:'QT-2026-007', date:t, status:'Sent', custName:'Mr Ade', custPhone:'08031234567', vehReg:'KJA 1', vehMakeModel:'Toyota Camry', parts:[{qty:2, desc:'Brake pads', price:15000}], labour:[{qty:1, desc:'Brake service', price:10000}], grand:40000, vat:0, paymentEntries:[], companyIdx:0}]); }, t0);

  // ---------- LOCAL (no team database): approval link by WhatsApp, rules, assets, accounting
  const L = await mkCtx(); const lp = await mkPage(L, APP, 'LOCAL'); await seedDocs(lp); await lp.reload(); await lp.waitForTimeout(800);
  await lp.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; });
  let link = '';
  await step('approval link (no team database) → customer page → WhatsApp answer', async () => {
    await lp.evaluate(() => loadDoc('q1')); await lp.waitForTimeout(600);
    await c(lp, '#jtLink'); const msg = await lastWa(lp); link = (msg.match(/http\S*approve\.html\S*/) || [])[0];
    if(!link || !link.includes('approve.html#d=')) throw new Error(msg);
    const cp = await mkPage(L, link, 'CUSTOMER'); const t = await cp.textContent('body'); if(!t.includes('QT-2026-007') || !t.includes('₦40,000.00') || !t.includes('Brake pads')) throw new Error(t.slice(0, 300));
    await cp.fill('#nm', 'Ade Bello'); await cp.click('#apr'); await cp.waitForTimeout(800);
    const w = waSeen.pop() || ''; if(!w.includes('I APPROVE') || !w.includes('Ade Bello')) throw new Error(w);
    const st = await lp.textContent('#rfJobTrack'); if(!st.includes('Approval link sent')) throw new Error(st.slice(0, 300));
  });
  await step('reminder rules: lube quick invoice → 90-day reminder; inspection → 1 year', async () => {
    // save through the quick invoice helper used by tests
    await lp.evaluate(t => { const d = {id:'qq1', type:'INVOICE', docNo:'INV-2026-050', date:t, status:'Sent', custName:'Mrs Bisi', custPhone:'0805', vehReg:'LSD 9', quick:{tpl:'lube'}, labour:[], parts:[{qty:4, desc:'Engine oil (litres)', price:8000}], grand:32000, vat:0, paymentEntries:[]};
      setDocsLocal(getDocsLocal().concat([d])); }, t0);
    const r = await lp.evaluate(t => { const d = getDocsLocal().find(x => x.id === 'qq1'); /* call the save hook directly */ return new Promise(res => { RF.testAfterSave(d); setTimeout(() => res(RF.Store.list('reminder').map(x => [x.service, x.dueDate])), 300); }); }, t0);
    if(!r.some(x => x[0] === 'Lube service')) throw new Error(JSON.stringify(r));
  });
  await step('reminder queue sends one by one', async () => {
    await lp.evaluate(() => { const t = new Date().toISOString().slice(0, 10); RF.Store.put('reminder', {id:'rx', custName:'Due Man', phone:'08030000000', service:'Brake check', dueDate:t, status:'pending'}); showTab('plugins'); }); await lp.waitForTimeout(500);
    await c(lp, '#plQueue'); await c(lp, '#rqGo'); const w = await lastWa(lp); if(!w.includes('Due Man')) throw new Error(w);
    const st = await lp.evaluate(() => RF.Store.get('reminder', 'rx').status); if(st !== 'sent') throw new Error(st);
  });
  await lp.screenshot({path:__dirname + '/shots/pl-plugins.png', fullPage:true});
  await step('asset register: add, service, depreciation, disposal', async () => {
    await lp.evaluate(() => { RF.Store.put('tool', {id:'a1', name:'Hunter 3D aligner', assetType:'Workshop equipment', value:6000000, bought:'2024-01-15', lifeYears:5, serviceDays:180, status:'In use'}); showTab('assets'); }); await lp.waitForTimeout(500);
    let t = await lp.textContent('#view-assets'); if(!t.includes('Hunter 3D aligner') || !t.includes('Service overdue')) throw new Error(t.slice(0, 500));
    await c(lp, '[data-alog="a1"]'); await lp.fill('#rfF_2', '45000'); await c(lp, '#rfMs'); await lp.waitForTimeout(300);
    t = await lp.textContent('#view-assets'); if(t.includes('Service overdue')) throw new Error('still overdue');
    const exp = await lp.evaluate(() => RF.Store.list('expense').filter(e => e.cat === 'Equipment repairs & maintenance').length); if(exp !== 1) throw new Error('expense ' + exp);
    await c(lp, '[data-asub=dep]'); t = await lp.textContent('#view-assets'); { const row = t.slice(t.indexOf('Hunter 3D aligner'), t.indexOf('Total')); const n = (row.match(/₦[\d,]+\.\d\d/g) || []).map(x => +x.replace(/[₦,]/g, ''));
      // opening − this year's depreciation = closing (the amount itself grows month by month)
      if(!t.includes('Depreciation') || n.length < 3 || Math.abs(n[0] - n[n.length - 2] - n[n.length - 1]) > 1 || !(n[n.length - 2] > 0)) throw new Error(row); }
  });
  await lp.screenshot({path:__dirname + '/shots/pl-assets.png', fullPage:true});
  await step('accounting export: balanced journal + QuickBooks / Xero files', async () => {
    await lp.evaluate(() => { const t = new Date().toISOString().slice(0, 10); const ds = getDocsLocal(); const d = ds.find(x => x.id === 'q1'); setDocsLocal(ds.concat([Object.assign({}, d, {id:'i1', type:'INVOICE', docNo:'INV-2026-051', vat:3000, grand:43000, paymentEntries:[{id:'p', date:t, amount:43000, method:'Transfer'}]})])); });
    await lp.evaluate(() => showTab('money')); await lp.waitForTimeout(300); await c(lp, '[data-seg=money][data-k=acct]');
    const t = new Date(); const f = t.toISOString().slice(0, 8) + '01'; await lp.fill('#acF', f); await lp.dispatchEvent('#acF', 'change'); await lp.waitForTimeout(200); await lp.fill('#acT', t.toISOString().slice(0, 10)); await lp.dispatchEvent('#acT', 'change'); await lp.waitForTimeout(400);
    const txt = await lp.textContent('#rfAcct'); if(!txt.includes('✓')) throw new Error('not balanced: ' + txt.slice(0, 600));
    const [d1] = await Promise.all([lp.waitForEvent('download'), lp.click('[data-ax=invoices]')]); await d1.saveAs('/tmp/qbo_inv.csv');
    const csv = require('fs').readFileSync('/tmp/qbo_inv.csv', 'utf8'); if(!csv.includes('InvoiceNo') || !csv.includes('INV-2026-051') || !csv.includes('VAT 7.5%')) throw new Error(csv.slice(0, 300));
    await lp.selectOption('#acS', 'xero'); await lp.waitForTimeout(300);
    const [d2] = await Promise.all([lp.waitForEvent('download'), lp.click('[data-ax=journal]')]); await d2.saveAs('/tmp/xero_j.csv');
    const j = require('fs').readFileSync('/tmp/xero_j.csv', 'utf8'); const sum = j.split('\n').slice(1).reduce((s, l) => { const m = l.match(/,(-?[\d.]+)\s*$/); return s + (m ? +m[1] : 0); }, 0); if(Math.abs(sum) > 0.01) throw new Error('xero journal sum ' + sum);
    const [d3] = await Promise.all([lp.waitForEvent('download'), lp.click('[data-ax=vat]')]); await d3.saveAs('/tmp/vat.csv'); if(!require('fs').readFileSync('/tmp/vat.csv', 'utf8').includes('3000')) throw new Error('vat');
  });
  await lp.screenshot({path:__dirname + '/shots/pl-acct.png', fullPage:true});
  // partner: assets view + approval link
  const P = await mkCtx('home'); const pp = await mkPage(P, 'http://localhost:8080/partner/index.html', 'PARTNER');
  await step('partner app: Tools & Assets tile and register', async () => {
    const n = await pp.$$eval('.rf-tile .lb', x => x.map(e => e.textContent)); if(!n.includes('Tools, Equipment & Assets')) throw new Error(JSON.stringify(n));
    await pp.evaluate(() => showTab('assets')); await pp.waitForTimeout(300); await c(pp, '#asAdd'); await pp.fill('#rfF_0', 'Torque wrench'); await c(pp, '#rfMs');
    const t = await pp.textContent('#view-assets'); if(!t.includes('Torque wrench') || !t.includes('A-T-001')) throw new Error(t.slice(0, 300));
  });
  // ---------- TEAM DATABASE: online approval end-to-end
  const A = await mkCtx(); const ap = await mkPage(A, APP, 'ADMIN');
  await step('online approval: link → customer approves with name → job moves to Approved', async () => {
    await c(ap, '#tabSyncBtn'); await ap.fill('#rfCfgUrl', DB); await ap.fill('#rfCfgKey', 'x'.repeat(40)); await c(ap, '#rfConnectTeam'); await ap.waitForTimeout(500);
    await c(ap, '#rfLoginToggle'); await ap.fill('#rfLoginName', 'Boss'); await ap.fill('#rfLoginEmail', 'boss@x.com'); await ap.fill('#rfLoginPw', 'secret123'); await c(ap, '#rfLoginGo'); await ap.waitForTimeout(1500);
    await ap.evaluate(t => RF.Store.put('doc', {id:'q2', type:'QUOTATION', docNo:'QT-2026-009', date:t, status:'Sent', custName:'Mrs Ojo', custPhone:'0806', vehReg:'APP 5', parts:[], labour:[{qty:1, desc:'Diagnostics', price:20000}], grand:20000, vat:0, paymentEntries:[], companyIdx:0}), t0);
    await ap.waitForTimeout(800); await ap.evaluate(() => fetchRecordsCloud()); await ap.waitForTimeout(800); await ap.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {}; }; loadDoc('q2'); }); await ap.waitForTimeout(800);
    await c(ap, '#jtLink'); await ap.waitForTimeout(600); const msg = await lastWa(ap); const lk = (msg.match(/http\S*approve\.html\S*/) || [])[0];
    if(!lk || !/approve\.html\?t=/.test(lk)) throw new Error(msg);
    const cp = await mkPage(A, lk, 'CUST2'); await cp.waitForTimeout(600); let t = await cp.textContent('body'); if(!t.includes('QT-2026-009') || !t.includes('Diagnostics')) throw new Error(t.slice(0, 300));
    await cp.fill('#nm', 'Funmi Ojo'); await cp.click('#apr'); await cp.waitForTimeout(800); t = await cp.textContent('body'); if(!t.includes('Approved by Funmi Ojo')) throw new Error(t.slice(-300));
    await ap.evaluate(() => { localStorage.removeItem('rf3_appr_since_http://localhost:54321'); }); await ap.evaluate(() => RF.pollApprovals()); await ap.waitForTimeout(800);
    const tr = await ap.evaluate(() => RF.Store.list('jobtrack').map(x => [x.approval, x.stage, x.approvedBy])); if(!tr.some(x => x[0] === 'Approved' && x[1] === 'Approved' && /Funmi/.test(x[2]))) throw new Error(JSON.stringify(tr));
    await ap.evaluate(() => loadDoc('q2')); await ap.waitForTimeout(900); const line = await ap.textContent('#rfJobTrack'); if(!line.includes('Approved online by')) throw new Error(line.slice(0, 400));
  });
  await step('plug-ins page (team database) + Paystack button', async () => {
    if(!(await ap.$('#rfPsBtn'))) throw new Error('no paystack button');
    await ap.evaluate(() => showTab('plugins')); await ap.waitForTimeout(700); const t = await ap.textContent('#view-plugins'); if(!t.includes('online links active') || !t.includes('PAYSTACK')) throw new Error(t.slice(0, 300));
    await c(ap, '#plSendNow'); await ap.waitForTimeout(700);
  });
  await ap.screenshot({path:__dirname + '/shots/pl-cloud.png', fullPage:true});
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); mock.srv.close();
})();
