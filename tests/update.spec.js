const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  for(const ed of ['garage', 'partner', '']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}});
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(ed + ' pageerror: ' + e.message));
    const step = async (n, fn) => { try{ await fn(); console.log('✓', ed || 'robotik', n); }catch(e){ console.log('✗', ed || 'robotik', n, e.message.split('\n')[0].slice(0, 250)); errors.push(ed + ' ' + n); } };
    const base = `http://localhost:8080/${ed ? ed + '/' : ''}`;
    await page.goto(base); await page.waitForTimeout(1500);
    await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(300);
    const openSetup = async () => { if(await page.$('#rfLanding.on .lc')) await page.click('#rfLanding.on .lc'); await page.evaluate(() => window.showTab('sync')); await page.waitForTimeout(500); };
    await step('button shows version', async () => { await openSetup(); const t = await page.textContent('#rfHardUpd + span'); if(!t.includes('Version ' + require('../version.json').version + ' ')) throw new Error(t); });
    await step('same version → says newest, no reload', async () => {
      await page.evaluate(() => window.__mark = 1); await page.click('#rfHardUpd');
      await page.waitForFunction(() => /already have the newest version/.test(document.body.textContent), null, {timeout:8000}).catch(() => {}); // waits for the server's answer (slow on a loaded machine)
      if(!(await page.evaluate(() => window.__mark))) throw new Error('reloaded');
      const tt = await page.textContent('body'); if(!/already have the newest version/.test(tt)) throw new Error('no toast');
    });
    await step('newer version → reloads fresh, data kept', async () => {
      await page.evaluate(() => { localStorage.setItem('rf-test-keep', 'yes'); window.__mark = 1; });
      await page.route('**/version.json*', r => r.fulfill({status:200, contentType:'application/json', body:'{"version":"11.99","notes":"test"}'}));
      await openSetup(); await page.click('#rfHardUpd');
      await page.waitForURL(u => /v=9\.9/.test(u) || !/v=/.test(u), {timeout:8000}); await page.waitForTimeout(2000);
      if(await page.evaluate(() => window.__mark)) throw new Error('did not reload');
      if(await page.evaluate(() => localStorage.getItem('rf-test-keep')) !== 'yes') throw new Error('data lost');
      if(/v=/.test(page.url())) throw new Error('url not cleaned ' + page.url());
      const caches = await page.evaluate(async () => (await caches.keys()).join());
      console.log('   caches after:', caches);
      await page.unroute('**/version.json*');
    });
    await step('offline → message', async () => {
      await ctx.setOffline(true); await openSetup(); await page.click('#rfHardUpd'); await page.waitForTimeout(500);
      if(!/You are offline/.test(await page.textContent('body'))) throw new Error('no offline msg'); await ctx.setOffline(false);
    });
    await ctx.close();
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
