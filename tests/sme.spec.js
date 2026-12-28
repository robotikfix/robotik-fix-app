// v11.3 AikiBridge SME: Lite edition of AikiBridge (consent gate, Lite home, HQ SME codes and verification); partner app unchanged
const { chromium } = require('playwright');
const mock = require('./mock-supabase.js');
const HQ = 'https://api-hq.robotikfix.com';
const N2 = v => Number(String(v).replace(/[^0-9.]/g, ''));
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']});
  const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik','0'); sessionStorage.setItem('rf_co_partner','0'); sessionStorage.setItem('rf_start','doc'); });
  await ctx.route(HQ + '/**', async route => { const r = route.request(); const u = r.url().replace(HQ, 'http://localhost:54321');
    let resp; try{ resp = await fetch(u, {method:r.method(), headers:r.headers(), body:['GET', 'HEAD'].includes(r.method()) ? undefined : r.postData()}); }catch(e){ return route.abort('connectionreset'); }
    await route.fulfill({status:resp.status, headers:Object.fromEntries(resp.headers), body:Buffer.from(await resp.arrayBuffer())}); });
  const errors = [];
  const mk = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
    await p.goto(url); await p.waitForTimeout(1200); await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {document:{write(){}, close(){}}}; }; }); return p; };
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0]); errors.push(n); } };
  const c = async (p, s) => { await p.click(s); await p.waitForTimeout(250); };

  const R = await mk('http://localhost:8080/index.html', 'HQ');
  await R.evaluate(() => { window.askConfirm = () => Promise.resolve(true); });
  await step('HQ admin signs in', async () => {
    await c(R, '#tabSyncBtn'); await R.fill('#rfCfgUrl', HQ); await R.fill('#rfCfgKey', 'sb_publishable_20-hdWEag4Y2LjGDO7dwyw_UNXAoODo'); await c(R, '#rfConnectTeam'); await R.waitForTimeout(500);
    await c(R, '#rfLoginToggle'); await R.fill('#rfLoginName', 'Abiodun'); await R.fill('#rfLoginEmail', 'boss@x.com'); await R.fill('#rfLoginPw', 'secret12'); await c(R, '#rfLoginGo'); await R.waitForTimeout(1000);
    if(await R.isVisible('#rfLogin')) throw new Error('login');
  });
  let code = '';
  await step('HQ creates an SME code (shows as waiting)', async () => {
    await c(R, '#rfTab_partners'); await R.waitForTimeout(400); await c(R, '[data-seg=partners][data-k=sme]'); await R.waitForTimeout(900);
    if(!(await R.isVisible('#smeCard'))) throw new Error('no SME card');
    await R.fill('#smeNewG', 'Mama Chidi Auto Works'); await c(R, '#smeNew'); await R.waitForTimeout(600);
    const k = mock.pkeys.find(x => x.garage === 'Mama Chidi Auto Works'); if(!k || !k.sme) throw new Error('code not created as SME'); code = k.code;
    if(!/not started/.test(await R.textContent('#smeList'))) throw new Error('not waiting');
  });
  const S = await mk('http://localhost:8080/sme/index.html?k=' + encodeURIComponent(code), 'SME');
  await step('a link with a code asks "Is this your garage?", then trades, then consent', async () => {
    if(!(await S.isVisible('#smeGate'))) throw new Error('no opening screen'); await S.waitForSelector('#smeYes'); await S.waitForTimeout(300);
    if(!/Mama Chidi Auto Works/.test(await S.textContent('#smeGate')) || !/Na your garage/.test(await S.textContent('#smeGate'))) throw new Error('garage not shown');
    await c(S, '#smeYes'); await c(S, '#smeNext'); if(await S.$('#smeC1')) throw new Error('went on without a trade'); await S.check('[data-tw=mech]'); await c(S, '#smeNext');
    const g = await S.textContent('#smeGate'); if(!/European Union/.test(g) || !/gree/.test(g)) throw new Error('consent text'); if(/fund/i.test(g)) throw new Error('funders mentioned at sign-up');
    await c(S, '#smeGo'); if(!(await S.$('#smeC1'))) throw new Error('started without consent');
    await S.check('#smeC1'); await c(S, '#smeGo'); await S.waitForSelector('#smeEnter'); if(!(await S.textContent('#smeMyCode')).includes(code)) throw new Error('code not shown'); await c(S, '#smeEnter');
    if(await S.isVisible('#smeGate')) throw new Error('still on the opening screen'); const k = mock.pkeys.find(x => x.code === code); if(!k.consent_at || k.consent_share) throw new Error(JSON.stringify(k));
  });
  await step('Lite home: big buttons and only the SME tabs', async () => {
    const n = await S.$$eval('#view-home [data-smego]', b => b.length); if(n !== 7) throw new Error('buttons ' + n);
    const tabs = await S.$$eval('.tabs button', b => b.map(x => x.textContent.trim()));
    if(tabs.length !== 6 || tabs.some(t => /Stock|Workshop|Team/.test(t))) throw new Error(tabs.join('|'));
    if(!/Mama Chidi Auto Works/.test(await S.textContent('#view-home'))) throw new Error('garage name');
    if(!/Mama Chidi Auto Works/.test(await S.evaluate(() => JSON.stringify(RF.Store.setting().brand || {})))) throw new Error('garage name not saved for documents');
    await S.screenshot({path:__dirname + '/shots/sme-home.png'});
  });
  await step('language switch to English', async () => {
    await c(S, '#smeLangH'); if(!/Not yet verified/.test(await S.textContent('#view-home'))) throw new Error('not English');
  });
  await step('HQ verifies the garage; SME sees credit after checking again', async () => {
    await R.bringToFront(); await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(500); await c(R, '[data-seg=partners][data-k=sme]'); await R.waitForTimeout(900);
    if(!/to check/.test(await R.textContent('#smeList'))) throw new Error('not signed up');
    await c(R, `[data-smev="${code}"]`); await R.waitForTimeout(600);
    const k = mock.pkeys.find(x => x.code === code); if(!k.verified_at) throw new Error('not verified');
    const pc = await R.evaluate(() => RF.Store.list('pcredit').map(x => [x.garage, x.limit, x.days, x.on])); if(!pc.some(x => x[0] === 'Mama Chidi Auto Works' && x[1] === 50000 && x[2] === 14 && x[3])) throw new Error('no starting credit ' + JSON.stringify(pc));
    await R.waitForTimeout(800); if(k.credit_limit !== 50000) throw new Error('snapshot not published ' + k.credit_limit);
    await S.bringToFront(); await c(S, '[data-smego=credit]'); await c(S, '#smeRef'); await S.waitForTimeout(800);
    const t = await S.textContent('#view-home'); if(!/Verified/.test(t) || !/50,000/.test(t)) throw new Error(t.slice(0, 300));
  });
  await step('credit rules: an invoice 10 days overdue pauses credit, shows a reminder at HQ and a warning on the garage phone', async () => {
    await R.bringToFront();
    await R.evaluate(() => { const d0 = new Date(Date.now() - 24 * 864e5).toISOString().slice(0, 10), due = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
      RF.Store.put('doc', {id:'smeinv1', type:'INVOICE', docNo:'INV-2026-901', partner:'Mama Chidi Auto Works', custName:'Mama Chidi Auto Works', date:d0, dueDate:due, grand:20000, status:'Sent', paymentEntries:[]}); });
    await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(400); await c(R, '[data-seg=partners][data-k=sme]'); await R.waitForTimeout(1500);
    const k = mock.pkeys.find(x => x.code === code); if(!k.credit_stopped || k.credit_owed !== 20000 || k.credit_overdue !== 20000) throw new Error(JSON.stringify(k));
    if(!(await R.isVisible('[data-smerem="0"]'))) throw new Error('no reminder');
    await c(R, '[data-smerem="0"]'); const u = decodeURIComponent(await R.evaluate(() => window.__opened.slice(-1)[0] || '')); if(!/INV-2026-901/.test(u) || !/20,000/.test(u)) throw new Error(u.slice(0, 200));
    await S.bringToFront(); await c(S, '#rfTab_home'); await c(S, '[data-smego=credit]'); await c(S, '#smeRef'); await S.waitForTimeout(800);
    const t = await S.textContent('#view-home'); if(!/paused/.test(t) || !/20,000/.test(t) || (t.match(/paused/g) || []).length !== 1) throw new Error(t.slice(0, 400));
    await S.screenshot({path:__dirname + '/shots/sme-credit.png'});
  });
  await step('total cap: HQ sets it and sees the limits against it', async () => {
    await R.bringToFront(); await c(R, '#smeCap'); await R.fill('.rf-modal input, #rfModal input', '40000').catch(() => {});
    const inp = await R.$('input[data-k="cap"], #f_cap, .rf-modal input[type=number]'); if(inp){ await inp.fill('40000'); }
    await R.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /^Save$/.test(x.textContent.trim()) && x.offsetParent); b && b.click(); }); await R.waitForTimeout(1500);
    if(!/above the total cap/.test(await R.textContent('#smeCard'))) throw new Error('no cap warning');
  });
  await step('Help offers WhatsApp to the field officer', async () => {
    await c(S, '#rfTab_home'); await c(S, '[data-smego=help]'); if(!(await S.isVisible('#smeWa'))) throw new Error('no help');
  });
  await step('New Job opens the Lite job card with an NRS-ready number', async () => {
    await c(S, '#rfTab_home'); await c(S, '[data-smego=doc]'); if(!(await S.isVisible('#view-doc'))) throw new Error('job card not open');
    if(await S.isVisible('#jcTech')) throw new Error('workshop-only field still shown');
    const no = await S.inputValue('#docNo'); if(!/^[A-Z2-9]{6}-JC-\d{4}-\d{3}$/.test(no)) throw new Error('number ' + no);
    if(no.includes(code.slice(3, 9))) throw new Error('secret code on the receipt');
  });
  await step('WhatsApp receipt: needs a phone and a line, then opens WhatsApp with the summary', async () => {
    await S.selectOption('#docType', 'INVOICE'); await S.waitForTimeout(300);
    await c(S, '#smeWaDoc'); if(await S.evaluate(() => window.__opened.length)) throw new Error('sent without phone');
    await S.fill('#custName', 'Tunde A.'); await S.fill('#custPhone', '0803 111 2222'); await S.fill('#vehReg', 'LND 452 KJ');
    await S.evaluate(() => { const tr = document.querySelector('#partsTable tbody tr') || (addRow('parts'), document.querySelector('#partsTable tbody tr'));
      tr.querySelector('.desc-input').value = 'Brake pads (front)'; tr.querySelector('.qty').value = '1'; tr.querySelector('.price').value = '18000'; calcAll(); });
    await c(S, '#smeWaDoc');
    const u = await S.evaluate(() => window.__opened[0] || ''); const t = decodeURIComponent(u);
    if(!/wa\.me\/2348031112222/.test(u) || !/Brake pads \(front\) x1/.test(t) || !/Receipt \/ Invoice [A-Z2-9]{6}-INV-/.test(t)) throw new Error(t.slice(0, 300));
    const sent = await S.evaluate(() => JSON.parse(localStorage.getItem('rf3_sme')).sent); if(!sent || !Object.values(sent)[0]) throw new Error('not counted');
    await S.screenshot({path:__dirname + '/shots/sme-jobcard.png'});
  });
  await step('after closing and reopening the app: still signed up, numbers keep the garage ID', async () => {
    await S.reload(); await S.waitForTimeout(1500);
    if(await S.isVisible('#smeGate')) throw new Error('asked for consent again');
    await c(S, '[data-smego=doc]'); const no = await S.inputValue('#docNo'); if(!/^[A-Z2-9]{6}-(JC|QT|INV)-\d{4}-\d{3}$/.test(no)) throw new Error('number ' + no);
  });
  await step('Share PDF on a phone: if the share sheet is refused, a fresh "Tap to share" button opens it', async () => {
    await S.evaluate(() => { window.__shares = 0; navigator.canShare = () => true; navigator.share = async () => { window.__shares++; };
      const blob = new Blob(['%PDF-1.4'], {type:'application/pdf'}); smeShareReady(new File([blob], 'X.pdf', {type:'application/pdf'}), blob, 'X.pdf', 'X', 'X'); });
    if(!(await S.isVisible('#smeShareGo'))) throw new Error('no tap-to-share button');
    await c(S, '#smeShareGo'); if(await S.evaluate(() => window.__shares) !== 1 || await S.$('#smeShareBox')) throw new Error('share not opened');
  });
  await step('voice: number words understood', async () => {
    const r = await S.evaluate(() => ['two thousand five hundred', '18,000', '5k', 'tousand', 'one hundred and twenty'].map(window.smeNum));
    if(JSON.stringify(r) !== JSON.stringify([2500, 18000, 5000, 1000, 120])) throw new Error(JSON.stringify(r));
  });
  await step('voice typing: told once that the voice goes to Google, then words go into the tapped box (numbers into price)', async () => {
    await S.evaluate(() => { window.__said = 'brake pad don finish'; window.webkitSpeechRecognition = function(){ const me = this;
      me.start = () => setTimeout(() => { me.onresult && me.onresult({results:[[{transcript:window.__said}]]}); me.onend && me.onend(); }, 50); me.stop = () => {}; }; window.SpeechRecognition = window.webkitSpeechRecognition; });
    await c(S, '#rfTab_home'); await c(S, '[data-smego=doc]'); await S.waitForTimeout(700);
    if(!(await S.isVisible('#smeMic'))) throw new Error('no mic button on the job card');
    await S.fill('#jcComplaint', ''); await S.focus('#jcComplaint'); await c(S, '#smeMic');
    if(!(await S.isVisible('#smeAsk')) || !/Google/.test(await S.textContent('#smeAsk'))) throw new Error('no Google notice');
    await c(S, '#smeAskOk'); await S.waitForTimeout(300);
    if(!/Brake pad don finish/.test(await S.inputValue('#jcComplaint'))) throw new Error('not typed: ' + await S.inputValue('#jcComplaint'));
    await S.selectOption('#docType', 'QUOTATION'); await S.waitForTimeout(400); await S.evaluate(() => { if(!document.querySelector('#partsTable tbody tr')) addRow('parts'); });
    const vis = await S.evaluate(() => { const el = [...document.querySelectorAll('input')].find(x => /price/i.test(x.className + x.id + (x.placeholder || '')) && x.offsetParent !== null); if(!el) return ''; el.id = el.id || 'smeTestPrice'; el.value = ''; return el.id; });
    if(!vis) throw new Error('no visible price box');
    await S.evaluate(() => { window.__said = 'two thousand five hundred'; }); await S.focus('#' + vis);
    await c(S, '#smeMic'); await S.waitForTimeout(300);
    const pv = await S.inputValue('#' + vis); if(N2(pv) !== 2500) throw new Error('price not set: ' + JSON.stringify(pv));
    if(await S.$('#smeAsk')) throw new Error('Google notice shown twice');
  });
  await step('read aloud speaks the job card', async () => {
    await S.evaluate(() => { window.__spoken = ''; speechSynthesis.speak = u => { window.__spoken = u.text; }; });
    await c(S, '#smeRead'); const t = await S.evaluate(() => window.__spoken); if(!/naira|Total/.test(t)) throw new Error('spoken: ' + t.slice(0, 120));
  });
  await step('voice note: record, keep with this job on the phone, play button appears', async () => {
    await c(S, '#smeVn'); await S.waitForTimeout(1200); if(await S.textContent('#smeVn') !== '■') throw new Error('not recording');
    await S.screenshot({path:__dirname + '/shots/sme-voice.png'}); await c(S, '#smeVn'); await S.waitForTimeout(800);
    const no = await S.inputValue('#docNo'); const has = await S.evaluate(async n => { const v = await window.smeVoiceNote.get(n); return !!(v && v.blob && v.blob.size > 0); }, no);
    if(!has) throw new Error('voice note not saved'); if(!(await S.isVisible('#smeVp'))) throw new Error('no play button');
    await c(S, '#rfTab_home'); await S.waitForTimeout(700); if(await S.isVisible('#smeVoice')) throw new Error('voice buttons on home');
  });
  await step('My Money and My Jobs open from the home buttons', async () => {
    await c(S, '#rfTab_home'); await c(S, '[data-smego=money]'); if(!(await S.isVisible('#view-money'))) throw new Error('money not open');
    await S.screenshot({path:__dirname + '/shots/sme-money.png'});
    await c(S, '#rfTab_home'); await c(S, '[data-smego=search]'); if(!(await S.isVisible('#view-search'))) throw new Error('records not open');
  });
  await step('funder dashboard is OFF by default: no tab at HQ and the phone sends no totals', async () => {
    await R.bringToFront(); await c(R, '[data-seg=partners][data-k=orders]'); await R.waitForTimeout(400); await c(R, '[data-seg=partners][data-k=sme]'); await R.waitForTimeout(1200);
    if(await R.$('[data-seg=partners][data-k=smedash]')) throw new Error('dashboard tab visible while off');
    if(!/Off/.test(await R.textContent('#smeCard'))) throw new Error('switch not shown as Off');
    await S.bringToFront(); await S.evaluate(() => window.smeSync()); await S.waitForTimeout(800);
    if(mock.smestats.length) throw new Error('totals sent while off');
  });
  await step('offline queue: a Book Robotik order that failed is re-sent when the network returns', async () => {
    const before = mock.porders.length;
    await S.evaluate(() => { RF.Store.put('porder', {id:'po-sme-q1', garage:'Mama Chidi Auto Works', service:'brake', qty:1, vehicles:'Toyota Corolla', created:new Date().toISOString(), delivered:false, error:''}); });
    await S.evaluate(() => window.dispatchEvent(new Event('online'))); await S.waitForTimeout(2500);
    if(mock.porders.length <= before) throw new Error('order not re-sent');
    if(!(await S.evaluate(() => RF.Store.get('porder', 'po-sme-q1').delivered))) throw new Error('not marked delivered');
  });
  await step('HQ switches the dashboard ON: tab appears, the phone sends its monthly totals, the dashboard shows them', async () => {
    await R.bringToFront(); await c(R, '#smeDashToggle'); await R.waitForTimeout(1200);
    if(!(await R.$('[data-seg=partners][data-k=smedash]'))) throw new Error('no dashboard tab');
    await S.bringToFront(); await S.evaluate(() => window.smeSync()); await S.waitForTimeout(1200);
    if(!(await S.isVisible('#smeShareQ'))) throw new Error('no sharing question after switch-on');
    if(mock.smestats.length) throw new Error('totals sent before the garage agreed');
    await c(S, '#smeShareYes'); await S.waitForTimeout(1800);
    if(!mock.pkeys.find(x => x.code === code).consent_share) throw new Error('sharing consent not recorded');
    const row = mock.smestats.find(x => x.code === code && x.month === new Date().toISOString().slice(0, 7)); if(!row || !(row.receipts_sent >= 1)) throw new Error('totals not sent ' + JSON.stringify(mock.smestats));
    if(JSON.stringify(row).match(/Tunde|0803/)) throw new Error('personal data in totals');
    await R.bringToFront(); await c(R, '[data-seg=partners][data-k=smedash]'); await R.waitForTimeout(1500);
    const t = await R.textContent('#view-partners'); if(!/FUNDER DASHBOARD/.test(t) || !/Garages signed up/.test(t) || !/Mama Chidi Auto Works/.test(t)) throw new Error(t.slice(0, 300));
    await R.screenshot({path:__dirname + '/shots/sme-dashboard.png'});
  });
  await step('HQ switches the dashboard OFF again: tab hidden', async () => {
    await c(R, '[data-seg=partners][data-k=sme]'); await R.waitForTimeout(1200); await c(R, '#smeDashToggle'); await R.waitForTimeout(1200);
    if(await R.$('[data-seg=partners][data-k=smedash]')) throw new Error('tab still shown');
  });
  const P = await mk('http://localhost:8080/partner/index.html', 'PARTNER');
  await step('AikiBridge (partner) app is unchanged: no SME screen, full tabs', async () => {
    if(await P.$('#smeGate')) throw new Error('SME gate in partner app');
    const tabs = await P.$$eval('.tabs button', b => b.map(x => x.textContent)); if(tabs.length !== 12 || !tabs.some(t => /Stock/.test(t)) || !tabs.some(t => /Send to Robotik Fix/.test(t))) throw new Error('partner tabs ' + tabs.join('|'));
  });
  await browser.close(); mock.srv.close();
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors) : 'NO ERRORS');
})();
