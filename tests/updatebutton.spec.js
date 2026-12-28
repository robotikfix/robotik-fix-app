// 11.12.1: "Update now" can be tapped on every opening screen (sign-up, trial, company choice, sign-in)
const { chromium } = require('playwright'); const B = 'http://localhost:8080/';
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']}), errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.replace(/\s+/g, ' ').slice(0, 300)); errors.push(n); } };
  for(const app of ['', 'partner/', 'sme/', 'garage/', 'fleet/', 'fleet-global/']) for(const login of [false, true]) await step((app || 'main') + (login ? ' at sign-in' : ' at opening') + ': the update button is on top', async () => {
    const c = await browser.newContext({viewport:{width:390, height:844}, serviceWorkers:'block'}), P = await c.newPage(); await c.route('**/version.json*', r => r.fulfill({status:200, contentType:'application/json', body:'{"version":"11.99.0","notes":"test"}'}));
    await P.goto(B + app); await P.waitForTimeout(1500); if(login) await P.evaluate(() => { const l = document.getElementById('rfLogin'); if(l) l.style.display = 'block'; }); await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await P.waitForTimeout(800);
    const r = await P.evaluate(() => { const b = document.querySelector('.rf-update button'); if(!b) return 'no button'; const q = b.getBoundingClientRect(), e = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); return e === b ? 'ok' : 'covered by ' + (e && (e.id || e.className)); }); if(r !== 'ok') throw new Error(r); await c.close(); });
  await browser.close(); console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'NO ERRORS'); process.exit(errors.length ? 1 : 0);
})();
