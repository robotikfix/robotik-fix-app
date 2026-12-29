const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  for(const url of ['http://localhost:8080/index.html', 'http://localhost:8080/garage/index.html']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2}); await ctx.route('https://ai.robotikfix.com/**', r => r.fulfill({status:404, headers:{'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*'}, contentType:'application/json', body:'{}'}));   // never the live server

    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js/i.test(m.text())) errors.push('console: ' + m.text()); });
    await page.goto(url); await page.waitForTimeout(900); if(await page.$('#rfLanding.on .lc')){ await page.click('#rfLanding.on .lc'); await page.waitForTimeout(300); }
    const ed = url.includes('garage') ? 'global' : 'robotik';
    const step = async (n, fn) => { try{ await fn(); console.log('✓', ed, n); }catch(e){ console.log('✗', ed, n, e.message.split('\n')[0]); errors.push(n); } };
    const c = async s => { await page.click(s); await page.waitForTimeout(150); };
    const setLine = async (desc, qty, price) => { const row = page.locator('#qLines tbody tr', {has:page.locator(`input.qd[value="${desc}"]`)}); await row.locator('.qq').fill(String(qty)); await row.locator('.qp').fill(String(price)); };
    const prints = []; await page.exposeFunction('__cap', h => prints.push(h));
    await page.evaluate(() => { window.open = () => { let buf = ''; return {document:{write:s => buf += s, close:() => window.__cap(buf)}}; }; });
    const save = async () => { await page.evaluate(() => document.getElementById('qSave').click()); await page.waitForTimeout(600); };
    const back = async () => { await c('#qBack'); if(await page.$('#confirmOk')) await c('#confirmOk'); };
    await step('picker lists 3 new services', async () => {
      await c('#rfTab_quick'); await page.waitForTimeout(300);
      for(const k of ['ac', 'elec', 'body', 'paint']) if(!await page.$(`[data-qnew=${k}]`)) throw new Error('missing ' + k);
      await page.screenshot({path:`${__dirname}/shots/qj-${ed}-picker.png`, fullPage:true});
    });
    await step('AC repair invoice', async () => {
      await c('[data-qnew=ac]'); await page.fill('#qCust', 'Tola Bello'); await page.fill('#qReg', 'LND 555 XY'); await page.fill('#qMake', 'Honda');
      await page.selectOption('#qF_gas', 'R134a'); await page.fill('#qF_gasQty', '550'); await page.fill('#qF_ventBefore', '24'); await page.fill('#qF_ventAfter', '6'); await page.selectOption('#qF_leakTest', 'UV dye'); await page.fill('#qF_leakAt', 'Condenser');
      await c('#qAllOk'); await page.selectOption('#qChk1', 'Repaired');
      await setLine('AC gas recharge (vacuum & refill)', 1, 15000); await setLine('AC gas R134a (kg)', 0.55, 20000); await setLine('Condenser', 1, 45000);
      await page.screenshot({path:`${__dirname}/shots/qj-${ed}-ac.png`, fullPage:true});
      await save();
      const d = await page.evaluate(() => RF.Store.list('doc').find(x => x.quick && x.quick.tpl === 'ac'));
      if(!d || d.grand !== 71000 || d.quick.fields.gasQty !== '550' || d.quick.checks['Condenser fan'] !== 'Repaired' || d.quick.checks['Drive belt'] !== 'OK') throw new Error(JSON.stringify(d && [d.grand, d.quick.fields, d.quick.checks]));
      await c('#qPrint'); await page.waitForTimeout(300); const p = prints.pop() || '';
      if(!/AC REPAIR INVOICE/.test(p) || !/Vent temp after/.test(p) || !/SYSTEM CHECKS/.test(p) || !/Condenser fan: <b class="">Repaired/.test(p)) throw new Error('print');
      require('fs').writeFileSync(`${__dirname}/shots/qj-${ed}-ac.html`, p);
    });
    await step('Bodywork invoice', async () => {
      await back(); await c('[data-qnew=body]'); await page.fill('#qCust', 'Leadway client — Mr Obi'); await page.fill('#qReg', 'KTU 22 BC');
      await page.selectOption('#qF_cause', 'Accident'); await page.fill('#qF_insurer', 'Leadway Assurance'); await page.fill('#qF_claimNo', 'CLM-7781');
      await c('[data-qpanel="Front bumper"]'); await c('[data-qpanel="Bonnet"]'); await c('[data-qpanel="LF fender"]');
      await setLine('Panel beating / dent repair (per panel)', 2, 25000); await setLine('Bumper', 1, 60000);
      await save();
      const d = await page.evaluate(() => RF.Store.list('doc').find(x => x.quick && x.quick.tpl === 'body'));
      if(!d || d.grand !== 110000 || d.quick.panels.join('|') !== 'Front bumper|Bonnet|LF fender' || d.quick.fields.claimNo !== 'CLM-7781') throw new Error(JSON.stringify(d && [d.grand, d.quick.panels, d.quick.fields]));
      await c('#qPrint'); await page.waitForTimeout(300); const p = prints.pop() || '';
      if(!/BODYWORK \/ PANEL BEATING INVOICE/.test(p) || !/PANELS REPAIRED/.test(p) || !/Leadway Assurance/.test(p)) throw new Error('print');
    });
    await step('Spray painting invoice + reopen', async () => {
      await back(); await c('[data-qnew=paint]'); await page.fill('#qCust', 'Ada Eze'); await page.fill('#qF_code', '1F7'); await page.fill('#qF_colour', 'Silver Metallic'); await page.selectOption('#qF_ptype', 'Metallic');
      await c('[data-qpanel="Rear bumper"]'); await setLine('Bumper spray', 1, 35000); await setLine('Clear coat / lacquer', 1, 8000);
      await save();
      const d = await page.evaluate(() => RF.Store.list('doc').find(x => x.quick && x.quick.tpl === 'paint'));
      if(!d || d.grand !== 43000 || d.quick.fields.code !== '1F7') throw new Error(JSON.stringify(d && [d.grand, d.quick.fields]));
      await back(); await page.evaluate(id => window.loadDoc(id), d.id); await page.waitForTimeout(400); if(await page.$('#adminPinOk')) {}
      const code = await page.inputValue('#qF_code').catch(() => ''); const on = await page.$$eval('[data-qpanel].on', b => b.map(x => x.dataset.qpanel));
      if(code !== '1F7' || on.join() !== 'Rear bumper') throw new Error('reopen ' + code + ' ' + on);
      await page.screenshot({path:`${__dirname}/shots/qj-${ed}-paint.png`, fullPage:true});
    });
    await step('Electrical invoice', async () => {
      await back(); await c('[data-qnew=elec]'); await page.fill('#qCust', 'Femi'); await page.fill('#qF_batRest', '12.1'); await page.fill('#qF_charging', '13.1'); await page.selectOption('#qF_batHealth', 'Replace');
      await page.selectOption('#qChk1', 'Needs attention'); await setLine('Electrical diagnosis & fault finding', 1, 10000); await setLine('Battery', 1, 85000);
      await save(); const d = await page.evaluate(() => RF.Store.list('doc').find(x => x.quick && x.quick.tpl === 'elec'));
      if(!d || d.grand !== 95000 || d.quick.fields.charging !== '13.1' || d.quick.checks['Alternator charging'] !== 'Needs attention') throw new Error(JSON.stringify(d && [d.grand, d.quick]));
      await c('#qPrint'); await page.waitForTimeout(300); const p = prints.pop() || ''; if(!/ELECTRICAL REPAIR INVOICE/.test(p) || !/Charging voltage/.test(p) || !/class="bad">Needs attention/.test(p)) throw new Error('print');
    });
    await step('home tiles', async () => {
      await page.evaluate(() => { const b = document.getElementById('rfTab_home'); if(b) b.click(); }); await page.waitForTimeout(300);
      const txt = await page.textContent('body'); for(const t of ['AC Repair', 'Electrical Repairs', 'Bodywork (Panel Beating)', 'Spray Painting', 'Technical Centre', 'Wiring Diagrams (Carmin)']) if(!txt.includes(t)) throw new Error('tile ' + t);
      await page.click('[data-hg=svc]'); await page.waitForTimeout(300);
      const svc = await page.$$eval('.rf-tile .lb', b => b.map(x => x.textContent)); if(svc.length !== 8 || !svc.includes('Electrical Repairs')) throw new Error('services ' + svc.join('|'));
      await page.screenshot({path:`${__dirname}/shots/qj-${ed}-services.png`});
      const opened = []; await page.evaluate(() => { window.open = u => { window.__op = u; return {}; }; }); await page.click('[data-hg=work]'); await page.waitForTimeout(300);
      await page.click('.rf-tile:has-text("Technical Centre")'); await page.waitForTimeout(400); if(!(await page.$('#rfTC'))) throw new Error('Technical Centre'); await page.click('#rfTC [data-a="close"]');
      await page.click('.rf-tile:has-text("Wiring Diagrams")'); await page.waitForTimeout(600); if(!/id=com\.min\.car/.test(await page.evaluate(() => window.__op))) throw new Error('carmin link');
    });
    await ctx.close();
  }
  console.log(errors.length ? 'FAIL ' + errors.join(' | ') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
