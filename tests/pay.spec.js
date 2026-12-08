// v5.1 features: conflicts kept & resolved, own edits never conflict, reception + QC sign-off, approval revisions,
// disc safety, tyre flags, stock reservations, financial summary, partner pickup/collection, safety warnings, VIN, consent
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const APP = 'http://localhost:8080/index.html', DB = 'http://localhost:54321';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  const mk = async tag => { const ctx = await browser.newContext({viewport:{width:390, height:844}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|serviceWorker|sw\.js/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
    p.on('dialog', d => d.accept()); await p.goto(APP); await p.waitForTimeout(600); return p; };
  const step = async (name, fn) => { try{ await fn(); console.log('✓', name); }catch(e){ console.log('✗', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };
  const click = async (p, s) => { await p.click(s); await p.waitForTimeout(200); };
  const signUp = async (p, name, email) => { await click(p, '#tabSyncBtn'); await p.fill('#rfCfgUrl', DB); await p.fill('#rfCfgKey', 'x'.repeat(40)); await click(p, '#rfConnectTeam'); await p.waitForTimeout(500);
    await click(p, '#rfLoginToggle'); await p.fill('#rfLoginName', name); await p.fill('#rfLoginEmail', email); await p.fill('#rfLoginPw', 'secret123'); await click(p, '#rfLoginGo'); await p.waitForTimeout(800); };
  const A = await mk('ADMIN');
  await signUp(A, 'Abiodun', 'boss@rf.com'); await A.evaluate(() => { RF.Cloud.stopPolling(); window.askConfirm = () => Promise.resolve(true); });
  const now = new Date().toISOString();
  mock.pay.intents.push({reference:'INV-7-AAA', doc_id:'inv7', doc_no:'INV-2026-007', amount_kobo:2500000, currency:'NGN', created_at:now, created_by:'Bola', source:'link', status:'posted'},
    {reference:'INV-8-BBB', doc_id:'inv8', doc_no:'INV-2026-008', amount_kobo:1200000, currency:'NGN', created_at:now, created_by:'Bola', source:'link', status:'pending', paidOnPaystack:true},
    {reference:'INV-9-CCC', doc_id:'inv9', doc_no:'INV-2026-009', amount_kobo:800000, currency:'NGN', created_at:now, created_by:'Abiodun', source:'link', status:'review'});
  mock.pay.ledger.push({reference:'INV-7-AAA', doc_id:'inv7', doc_no:'INV-2026-007', amount_kobo:2500000, currency:'NGN', posted_at:now, posted_via:'webhook', channel:'card'});
  mock.pay.reviews.push({reference:'INV-9-CCC', reason:'Payment is more than the balance left on INV-2026-009 (someone may have recorded it by hand)', details:{}, created_at:now, resolved_at:null},
    {reference:'ODD-REF-1', reason:'Paystack payment with an unknown reference', details:{amount_kobo:50000}, created_at:now, resolved_at:null});
  await step('Money → Online payments shows received, waiting and review', async () => {
    await A.evaluate(() => showTab('money')); await A.waitForTimeout(300); await click(A, '[data-seg=money][data-k=pay]'); await A.waitForTimeout(900);
    const t = await A.textContent('#rfPayRecon');
    for(const w of ['₦25,000', 'Waiting for payment', 'INV-2026-008', 'Needs review', 'unknown reference', 'more than the balance']) if(!t.includes(w)) throw new Error('missing ' + w + ' in ' + t.slice(0, 500));
    const kp = await A.$$eval('#rfPayRecon .rf-kpi .v', a => a.map(x => x.textContent)); if(kp[0] !== '₦25,000.00' || kp[3] !== '2' || !kp[2].startsWith('1')) throw new Error(kp.join(' | '));
  });
  await step('filter + search', async () => {
    await A.selectOption('#payF', 'Needs review'); await A.waitForTimeout(700); const n = await A.$$eval('#rfPayRecon .rf-row', a => a.length); if(n !== 2) throw new Error('rows ' + n);
    await A.fill('#payQ', 'INV-2026-009'); await A.dispatchEvent('#payQ', 'change'); await A.waitForTimeout(700); const n2 = await A.$$eval('#rfPayRecon .rf-row', a => a.length); if(n2 !== 1) throw new Error('rows ' + n2);
  });
  await step('closing a review needs a real note and adds no money', async () => {
    await click(A, '[data-payclose="INV-9-CCC"]'); await A.fill('#payNote', 'ok'); await click(A, '#payNoteOk'); if(mock.pay.reviews[0].resolved_at) throw new Error('closed with short note');
    await A.fill('#payNote', 'Customer refunded on Paystack 9 Nov'); await click(A, '#payNoteOk'); await A.waitForTimeout(900);
    const r = mock.pay.reviews[0]; if(!r.resolved_at || r.resolved_by !== 'Abiodun') throw new Error(JSON.stringify(r));
    if(mock.pay.ledger.length !== 1) throw new Error('money added');
  });
  await step('Check with Paystack now posts a paid link', async () => {
    await A.selectOption('#payF', 'all'); await A.fill('#payQ', ''); await A.dispatchEvent('#payQ', 'change'); await A.waitForTimeout(700);
    await click(A, '#payNow'); await A.waitForTimeout(1200);
    if(mock.pay.reconcileCalls !== 1) throw new Error('not called');
    const t = await A.textContent('#rfPayRecon'); if(!t.includes('by reconcile')) throw new Error(t.slice(0, 400));
    const kp = await A.$$eval('#rfPayRecon .rf-kpi .v', a => a.map(x => x.textContent)); if(kp[0] !== '₦37,000.00' || !kp[2].startsWith('0')) throw new Error(kp.join(' | '));
  });
  await step('automatic checking SQL schedules both jobs with one secret', async () => {
    await click(A, '#paySched'); const t = await A.inputValue('#paySchedOut textarea');
    if(!t.includes('rf-payment-check') || !t.includes('*/15 * * * *') || !t.includes('rf-daily-reminders') || !t.includes('reconcile-payments') || (t.match(/x-cron-secret', '([^']+)'/g) || []).length !== 2) throw new Error(t);
  });
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
