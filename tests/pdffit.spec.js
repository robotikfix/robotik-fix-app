const { chromium } = require('playwright'); const fs = require('fs');
const b64 = f => 'data:image/' + (f.endsWith('png') ? 'png' : 'jpeg') + ';base64,' + fs.readFileSync(__dirname + '/fixtures/' + f).toString('base64');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const errors = []; const page = await (await browser.newContext({viewport:{width:900, height:1200}})).newPage();
  page.on('pageerror', e => errors.push('pageerror ' + e.message));
  await page.goto('http://localhost:8080/'); await page.waitForTimeout(1400);
  const photos = [['tall.jpg', 'Tall 1:2'], ['wide.jpg', 'Wide 7:3'], ['square.jpg', 'Square'], ['vwide.jpg', 'Very wide 4:1']].map(([f, cap]) => ({src:b64(f), cap}));
  const sig = b64('sigwide.png');
  const html = await page.evaluate(([photos, sig]) => { const co = (window.COMPANIES || [])[0]; return RF.saleHtml({type:'QUOTATION', no:'SQ-2026-099', date:'2026-11-18', companyIdx:0, validDays:14, cust:{name:'Test'}, items:[{desc:'Brake Drum Boring Tool', qty:1, unit:'pcs', price:250000}], photos, useSig:false}); }, [photos, sig]);
  // render like shareHtmlPdf does, add a wide signature in a fixed box like the letters/receipts layout
  const res = await page.evaluate(async ([html, sig]) => {
    const holder = document.createElement('div'); holder.style.cssText = 'position:fixed;left:0;top:0;width:7.27in;background:#fff;z-index:99999;';
    holder.innerHTML = html + `<div class="lh-sig" style="height:120px;position:relative;border-bottom:1px solid #000;margin-top:10px"><img id="tsig" src="${sig}" style="position:absolute;left:0;bottom:4px;height:116px;max-width:300px;object-fit:contain"></div>`;
    document.body.appendChild(holder);
    await Promise.all([...holder.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : null));
    const imgs = [...holder.querySelectorAll('img')];
    const outer = () => imgs.map(i => { const r = i.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','); });
    const before = outer();
    const ratioIn = i => { const cs = getComputedStyle(i), pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight), pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom); return (i.clientWidth - pl - pr) / (i.clientHeight - pt - pb); };
    const warpBefore = imgs.map(i => +(ratioIn(i) / (i.naturalWidth / i.naturalHeight)).toFixed(3));
    window.__holder = holder;
    const undo = await window.rfFitImages(holder);
    const after = outer();
    const warpAfter = imgs.map(i => +(ratioIn(i) / (i.naturalWidth / i.naturalHeight)).toFixed(3));
    return {before, after, warpBefore, warpAfter, n:imgs.length};
  }, [html, sig]);
  console.log('pictures:', res.n);
  console.log('shape error BEFORE (1 = correct):', res.warpBefore.join('  '));
  console.log('shape error AFTER  (1 = correct):', res.warpAfter.join('  '));
  const moved = res.before.filter((b, i) => b !== res.after[i]).length;
  console.log('layout boxes moved:', moved);
  if(res.warpAfter.some(x => Math.abs(x - 1) > 0.01)) errors.push('still warped');
  if(moved) errors.push('layout moved');
  // picture of what the PDF maker draws (it ignores object-fit, i.e. "fill"): after the fix
  await page.addStyleTag({content:'#__x{}'}); await page.evaluate(() => { __holder.querySelectorAll('img').forEach(i => i.style.setProperty('object-fit', 'fill', 'important')); });
  await page.evaluate(() => window.scrollTo(0, 0)); const box = await page.evaluate(() => { const r = __holder.querySelector('.sl-ph').getBoundingClientRect(); return {x:r.left, y:r.top, width:r.width, height:r.height + 140}; });
  await page.screenshot({path:'/tmp/fit-after.png', clip:box});
  // and BEFORE: re-render without the fix, forced to "fill" like html2canvas
  await page.evaluate(([html, sig]) => { __holder.innerHTML = html + `<div style="height:120px;position:relative;border-bottom:1px solid #000;margin-top:10px"><img src="${sig}" style="position:absolute;left:0;bottom:4px;height:116px;max-width:300px;object-fit:fill"></div>`; __holder.querySelectorAll('img').forEach(i => i.style.setProperty('object-fit', 'fill', 'important')); }, [html, sig]);
  await page.waitForTimeout(400); await page.screenshot({path:'/tmp/fit-before.png', clip:box});
  // the three PDF paths call the fix: stub the PDF tool and look at the pictures at the moment it runs
  const seen = await page.evaluate(async () => {
    const out = []; window.html2pdf = () => { const o = {set:() => o, from:el => { o.el = el; return o; }, outputPdf:async () => { const im = o.el.querySelector('.sl-ph img, img'); out.push(im ? getComputedStyle(im).paddingTop : 'noimg'); return new Blob(['%PDF'], {type:'application/pdf'}); }}; return o; };
    navigator.canShare = () => false; HTMLAnchorElement.prototype.click = function(){};
    const s = RF.Store.list('sale')[0];
    return out;
  });
  console.log(errors.length ? 'ERRORS: ' + errors.join(' | ') : 'NO ERRORS'); await browser.close();
})();
