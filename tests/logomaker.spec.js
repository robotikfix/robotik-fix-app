const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = [];
  for(const ed of ['garage', 'partner']){
    const ctx = await browser.newContext({viewport:{width:390, height:844}, deviceScaleFactor:2});
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('dialog', d => d.accept());
    page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|serviceWorker/i.test(m.text())) errors.push('console: ' + m.text()); });
    const step = async (n, fn) => { try{ await fn(); console.log('✓', ed, n); }catch(e){ console.log('✗', ed, n, e.message.split('\n')[0].slice(0, 300)); errors.push(ed + ' ' + n); } };
    const c = async s => { await page.click(s); await page.waitForTimeout(250); };
    await page.goto(`http://localhost:8080/${ed}/index.html`); await page.waitForTimeout(1500);
    await step('open setup & logo maker', async () => {
      if(!await page.$('#rfB1Name')){ const t = await page.$('#tabSyncBtn') || await page.$('#rfTab_sync'); if(t) await t.click(); await page.waitForTimeout(500); }
      await page.fill('#rfB1Name', 'MAMA TUNDE MOTORS NIG. LTD'); await page.fill('#rfBShort', 'Mama Tunde Motors');
      await c('#rfBLogoMake');
      const n = await page.$$eval('#rfLogoMaker [data-lmuse]', b => b.length); if(n !== 4) throw new Error('designs ' + n);
      if(await page.inputValue('#lmName') !== 'MAMA TUNDE MOTORS NIG. LTD') throw new Error('name');
      await page.locator('#rfLogoMaker').screenshot({path:`${__dirname}/shots/lm-${ed}-1.png`});
    });
    await step('shuffle + all designs, long & short names render', async () => {
      const before = await page.$$eval('#rfLogoMaker img', i => i.map(x => x.src).join());
      await c('#lmShuffle'); const after = await page.$$eval('#rfLogoMaker img', i => i.map(x => x.src).join()); if(before === after) throw new Error('same');
      const ok = await page.evaluate(async () => { const names = ['A', 'OK AUTO', 'MAMA TUNDE MOTORS NIG. LTD', 'BROTHERS UNITED INTERNATIONAL AUTOMOBILE WORKSHOP & SPARES']; const bad = [];
        for(const n of names) for(const design of Object.keys(RF.LM_DESIGNS)){ const svg = RF.lmSvg({design, name:n, tag:'AUTO REPAIRS', pal:['#1F3864', '#E30613'], icon:'car'});
          const img = new Image(); const r = await new Promise(ok => { img.onload = () => ok(img.naturalWidth); img.onerror = () => ok(0); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }); if(!r) bad.push(design + ':' + n); }
        return bad; });
      if(ok.length) throw new Error(ok.join(' | '));
      await page.locator('#rfLogoMaker').screenshot({path:`${__dirname}/shots/lm-${ed}-2.png`});
    });
    await step('picture choice: spare parts', async () => {
      await page.selectOption('#lmPic', 'piston'); await page.waitForTimeout(400);
      const srcs = await page.$$eval('#rfLogoMaker img', i => i.map(x => decodeURIComponent(x.src))); if(srcs.length !== 4 || srcs.some(x => !x.includes('M44 48 H56'))) throw new Error('not all pistons');
      await page.selectOption('#lmPic', 'abstract'); await page.waitForTimeout(400);
      const ab = await page.$$eval('#rfLogoMaker img', i => i.map(x => decodeURIComponent(x.src))); if(ab.length !== 4 || ab.some(x => !/letter-spacing="5"/.test(x))) throw new Error('abstract');
      await page.locator('#rfLogoMaker').screenshot({path:`${__dirname}/shots/lm-${ed}-abstract.png`});
      const mix = await page.evaluate(() => RF.lmGenerate('X Motors', '', 'mix').map(d => d.design)); if(mix.filter(d => d.startsWith('ab_')).length !== 2) throw new Error('mix ' + mix);
      await page.selectOption('#lmPic', 'parts'); await page.waitForTimeout(400);
      await page.locator('#rfLogoMaker').screenshot({path:`${__dirname}/shots/lm-${ed}-parts.png`});
    });
    await step('edit words, use a logo, save', async () => {
      await page.fill('#lmTag', 'TYRES · BRAKES · AC'); await page.waitForTimeout(800);
      if(!(await page.$$eval('#rfLogoMaker img', i => decodeURIComponent(i[0].src)))) throw new Error('img');
      const src = await page.$$eval('#rfLogoMaker img', i => decodeURIComponent(i[0].src)); if(!src.includes('TYRES')) throw new Error('tag not applied');
      await c('[data-lmuse="1"]'); await page.waitForTimeout(400);
      const pv = await page.getAttribute('#rfBLogoPrev', 'src'); if(!pv || !pv.startsWith('data:image/png')) throw new Error('preview ' + (pv || '').slice(0, 30));
      if(await page.$('[data-lmuse]')) throw new Error('maker still open');
      await c('#rfBSave'); await page.waitForTimeout(500);
      const logo = await page.evaluate(() => (RF.Store.setting().brand || {}).logo || ''); if(!logo.startsWith('data:image/png') || logo.length < 3000) throw new Error('saved ' + logo.length);
    });
    await ctx.close();
  }
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
