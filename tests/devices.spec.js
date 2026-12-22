// v11.2 MOBILE, TABLET AND DESKTOP: each app (AikiPro HQ and garage, WakaFleet, WakaFleet Global, AikiBridge, CoolKampe)
// opens at phone (390 px), tablet (820 px) and desktop (1366 px) with its new name, no page errors and nothing scrolling
// sideways on its main screens; the tracking page fits a phone.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const B = process.env.RF_BASE || 'http://localhost:8080/', errors = [];
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const apps = [['', 'AikiPro by Robotik', ['home', 'doc', 'workshop', 'stock', 'system']], ['garage/', 'AikiPro by Robotik', ['home', 'doc', 'workshop', 'money']],
    ['fleet/', 'WakaFleet by Robotik', ['home', 'fvehicles', 'ffuel', 'freports']], ['fleet-global/', 'WakaFleet Global by Robotik', ['home', 'fvehicles', 'fservice']],
    ['partner/', 'AikiBridge by Robotik', ['home', 'doc', 'workshop']]];
  for(const [w, h, label] of [[390, 844, 'phone'], [820, 1180, 'tablet'], [1366, 900, 'desktop']]){
    await step(label + ' (' + w + ' px): every app opens with its name, its main screens fit, no errors', async () => {
      for(const [path, name, tabs] of apps){
        const ctx = await browser.newContext({viewport:{width:w, height:h}, isMobile:w < 500, hasTouch:w < 900});
        await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_co_partner', '0'); sessionStorage.setItem('rf_start', 'doc'); localStorage.setItem('fleet:rf3_partner_code', 'RF-TESTFLEET'); localStorage.setItem('fleetg:rf3_partner_code', 'RF-TESTFLEET'); });
        const p = await ctx.newPage(); const pe = []; p.on('pageerror', e => pe.push(e.message)); p.on('dialog', d => d.dismiss());
        await p.goto(B + path + 'index.html'); await p.waitForTimeout(900);
        const t = await p.title(); if(!t.includes(name.split(' by ')[0])) throw new Error(path + ' title ' + t);
        const m = await (await p.request.get(B + path + 'manifest.webmanifest')).json(); if(m.name !== name && !m.name.startsWith(name)) throw new Error(path + ' manifest ' + m.name);
        for(const tab of tabs){
          await p.evaluate(v => { try{ window.showTab(v); }catch(e){} }, tab); await p.waitForTimeout(350);
          const over = await p.evaluate(() => { const v = [...document.querySelectorAll('[id^=view-]')].find(x => x.offsetParent); const doc = document.documentElement.scrollWidth - document.documentElement.clientWidth; return {doc, view:v ? v.scrollWidth - v.clientWidth : 0}; });
          if(over.doc > 2) throw new Error(path + ' ' + tab + ' scrolls sideways by ' + over.doc + ' px');
        }
        if(pe.length) throw new Error(path + ' ' + pe[0]); await ctx.close();
      }
    });
  }
  await step('CoolKampe opens with its name at phone and desktop sizes', async () => {
    for(const w of [390, 1366]){ const p = await browser.newPage({viewport:{width:w, height:900}}); const pe = []; p.on('pageerror', e => pe.push(e.message));
      await p.goto(B + 'ac/index.html'); await p.waitForTimeout(600); if(!/CoolKampe/.test(await p.title())) throw new Error(await p.title());
      const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if(over > 2) throw new Error('scrolls ' + over); if(pe.length) throw new Error(pe[0]); await p.close(); }
  });
  await step('the tracking page fits a phone and shows how to get in', async () => {
    const p = await browser.newPage({viewport:{width:360, height:740}, isMobile:true}); await p.goto(B + 'track.html'); await p.waitForTimeout(500);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if(over > 2) throw new Error('scrolls ' + over);
    if(!/private link/.test(await p.textContent('#app'))) throw new Error('no instruction'); await p.close();
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
