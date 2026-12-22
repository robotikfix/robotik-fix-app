// v10.8 line-by-line approval and v11.0 customer portal: the customer unticks a quotation line, the workshop sees
// "approved 1 of 2" and removes the other; the tracking page shows service reports, invoices with balance, and books a visit.
const { chromium } = require('playwright'); const mock = require('./mock-supabase.js');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const BASE = process.env.RF_BASE || 'http://localhost:8080/';
  const HQ = 'https://api-hq.robotikfix.com', errors = [];
  const ctx = await browser.newContext({viewport:{width:430, height:900}});
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const t = new Date().toLocaleDateString('en-CA'), rec = (id, kind, data) => mock.records.set(id, {id, kind, deleted:false, rev:1, updated_at:new Date().toISOString(), data});
  rec('jcP', 'doc', {type:'JOB CARD', docNo:'JC-P', date:t, custName:'Mrs Funke Adeyemi', vehReg:'LSR 110 AA', vehMakeModel:'Toyota Highlander'});
  rec('invP', 'doc', {type:'INVOICE', docNo:'INV-P', date:t, custName:'Mrs Funke Adeyemi', vehReg:'LSR 110 AA', grand:85000, paymentEntries:[{amount:50000}]});
  rec('lP', 'joblink', {from:'jcP', to:'invP'});
  rec('wsP', 'wsheet', {rootId:'jcP', type:'brake', date:t, extra:{note:'Rear discs worn'}, rows:[{label:'Front Left disc', res:'Pass (−0.5 mm)', bad:false}, {label:'Rear Left disc', res:'Below minimum — replace, not safe to resurface', bad:true}]});
  mock.approvals.set('tokL_portal_test_token_0001', {token:'tokL_portal_test_token_0001', doc_id:'qP', doc_no:'QT-P', status:'pending', created_at:new Date().toISOString(), expires_at:new Date(Date.now() + 864e5).toISOString(),
    data:{docNo:'QT-P', date:t, custName:'Mrs Funke Adeyemi', vehReg:'LSR 110 AA', labour:[{qty:1, desc:'Front pads', price:30000}, {qty:1, desc:'Rear discs', price:80000}], parts:[], grand:110000}});

  await step('10.8 approval page: each line has a tick box; unticking one shows the new subtotal and approves 1 of 2', async () => {
    const P = await ctx.newPage(); P.on('pageerror', e => errors.push('approve pageerror: ' + e.message)); P.on('dialog', d => d.accept());
    await P.goto(BASE + 'approve.html?t=tokL_portal_test_token_0001'); await P.waitForTimeout(1200);
    if((await P.$$('.lnc')).length !== 2) throw new Error('no tick boxes');
    await P.uncheck('.lnc[data-i="1"]'); await P.waitForTimeout(200); const note = await P.textContent('#pickNote'); if(!/approving 1 of 2/.test(note) || !/30,000/.test(note)) throw new Error(note);
    await P.fill('#nm', 'Funke Adeyemi'); await P.click('#apr'); await P.waitForTimeout(800);
    const a = mock.approvals.get('tokL_portal_test_token_0001'); if(a.status !== 'approved' || !a.decided_lines || a.decided_lines.filter(x => x.ok).length !== 1 || a.decided_lines[1].ok !== false) throw new Error(JSON.stringify(a.decided_lines));
    if(!/You approved 1 of 2 lines/.test(await P.textContent('body'))) throw new Error('no partial message'); await P.close();
  });
  await step('11.0 tracking page (opened with an 11.2 private link): service report results and the invoice balance', async () => {
    const P = await ctx.newPage(); P.on('pageerror', e => errors.push('track pageerror: ' + e.message));
    const tokP = 'portal11_link_secret_abcdefghijklmnop';   // 11.2: a private link made by the workshop
    mock.portal.links.push({id:'l-p11', hash:require('crypto').createHash('sha256').update(tokP).digest('hex'), root_id:'jcP', rk:'LSR110AA', nk:'mrsfunkeadeyemi', via:'link', created_at:new Date().toISOString(), expires_at:new Date(Date.now() + 864e5).toISOString(), uses:0});
    await P.goto(BASE + 'track.html#t=' + tokP); await P.waitForTimeout(1500);
    const b = (await P.textContent('body')).replace(/\s+/g, ' ');
    if(!/Service reports/.test(b) || !/Brake resurfacing/.test(b) || !/Below minimum — replace/.test(b) || !/Rear discs worn/.test(b)) throw new Error(b.slice(0, 500));
    if(!/INV-P/.test(b) || !/₦35,000\.00/.test(b)) throw new Error('invoice balance missing: ' + b.slice(0, 600));
    await P.fill('#bkD', new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA')); await P.fill('#bkT', '10:30'); await P.fill('#bkN', 'Wheel alignment'); await P.click('#bkGo'); await P.waitForTimeout(800);
    if(!/Request sent for/.test(await P.textContent('body'))) throw new Error('no confirmation');
    const ap = [...mock.records.values()].find(r => r.kind === 'appt' && r.data.source === 'portal'); if(!ap || ap.data.status !== 'Requested' || ap.data.service !== 'Wheel alignment') throw new Error(JSON.stringify(ap)); await P.close();
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); mock.srv.close(); process.exit(errors.length ? 1 : 0);
})();
