const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, acceptDownloads:true});
  await ctx.addInitScript(() => { localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); });
  const errors = [], step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const F = await ctx.newPage(); F.on('pageerror', e => { if(!/planted test error/.test(e.message)) errors.push('pageerror: ' + e.message); });
  await F.goto('http://localhost:8080/fleet/'); await F.waitForTimeout(1000);
  await step('uncaught errors are kept, scrubbed and shown in Setup', async () => {
    await F.evaluate(() => setTimeout(() => { throw new Error('planted test error for ada@example.com 0803 251 6258 key=abc123'); }, 0)); await F.waitForTimeout(300);
    const q = await F.evaluate(() => RF.errQueue()); const m = q[q.length - 1] && q[q.length - 1].message;
    if(!m || !/planted/.test(m) || /ada@|6258|abc123/.test(m)) throw new Error(m);
    await F.evaluate(() => window.showTab('sync')); await F.waitForTimeout(400);
    const t = await F.textContent('#rfErrs'); if(!/planted test error/.test(t)) throw new Error(t.slice(0, 200));
  });
  await step('QuickBooks Online and Sage journal files', async () => {
    const r = await F.evaluate(() => { const S = RF.Store, d = new Date().toISOString().slice(0, 10); const v = S.put('truck', {plate:'KJA 999 ZZ', fleetNo:'Z-9', status:'active'});
      S.put('ffuel', {vehicleId:v.id, date:d, litres:50, cost:45000, receiptNo:'R1'}); S.put('fservice', {vehicleId:v.id, date:d, type:'Brakes', cost:20000, ref:'INV-9', vendor:'Ade'});
      const P = {f:d.slice(0, 8) + '01', t:d}; return {q:RF.qboCsv(P, 'dmy'), s:RF.sageCsv(P, 'mdy')}; });
    const q = r.q, s = r.s, sum = (rows, i) => rows.slice(1).reduce((a, x) => a + (+x[i] || 0), 0);
    if(q[0][0] !== 'Journal No.' || q.length < 5 || sum(q, 3) !== sum(q, 4) || sum(q, 3) !== 65000) throw new Error(JSON.stringify(q));
    if(s[0][3] !== 'Ledger Account' || sum(s, 9) !== sum(s, 10) || !/^\d\d\/\d\d\/\d{4}$/.test(s[1][1])) throw new Error(JSON.stringify(s.slice(0, 3)));
    const d = s[1][1].split('/'); if(+d[0] > 12) throw new Error('not MM/DD ' + s[1][1]);
  });
  await step('export buttons on Reports → Accounting export', async () => {
    await F.evaluate(() => window.showTab('freports')); await F.waitForTimeout(300);
    await F.evaluate(() => document.querySelector('[data-seg="freports"][data-k="acct"]').click()); await F.waitForTimeout(500);
    const [dl] = await Promise.all([F.waitForEvent('download'), F.evaluate(() => document.getElementById('acQbo').click())]);
    if(!/quickbooks_journal/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
    if(!(await F.$('#acSage')) || !(await F.$('#acDf'))) throw new Error('sage/date format missing');
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
