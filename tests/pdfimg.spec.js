// v11.19.3: pictures kept in the cloud (logo, signature, quotation photos) must appear in the PDF, not only on screen.
const { chromium } = require('playwright'); const { spawn } = require('child_process');
(async () => {
  const stub = spawn('python3', [__dirname + '/helpers/storage_stub.py', '8091'], {stdio:'ignore'});
  await new Promise(r => setTimeout(r, 700));
  const errors = [];
  try{
    const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights']});
    const page = await (await browser.newContext({viewport:{width:900, height:1200}, serviceWorkers:'block'})).newPage();
    page.on('pageerror', e => errors.push('pageerror ' + e.message));
    // the app's security rules allow pictures only from robotikfix.com; let this test page also take them from the stand-in storage
    await page.route('http://localhost:8080/', async route => { const r = await route.fetch(); route.fulfill({response:r, body:(await r.text()).replace(/img-src /g, 'img-src http://localhost:8091 ')}); });
    await page.goto('http://localhost:8080/'); await page.waitForTimeout(1400);
    const S = 'http://localhost:8091/storage/v1/object/public/media/';
    const r = await page.evaluate(async S => {
      const pdfImages = async el => { const b = await html2pdf().set({margin:0.5, image:{type:'jpeg', quality:0.9}, html2canvas:{scale:1, useCORS:true}, jsPDF:{unit:'in', format:'a4'}}).from(el).outputPdf('blob'); return b.size; };
      const make = (noPhotos) => { const h = document.createElement('div'); h.style.cssText = 'position:fixed;left:0;top:0;width:7.27in;background:#fff;z-index:99999';
        h.innerHTML = RF.saleHtml({type:'QUOTATION', no:'SQ-T-1', date:'2026-12-31', companyIdx:0, validDays:14, cust:{name:'Test'}, items:[{desc:'Item', qty:1, unit:'pcs', price:1000}], photos:noPhotos ? [] : [{src:S + 'wide.jpg', cap:'Photo'}, {src:S + 'square.jpg', cap:'Photo 2'}], useSig:false});
        document.body.appendChild(h); return h; };
      const Cloud = RF.Cloud; const keep = {cfg:Cloud.cfg, token:Cloud.token};
      Cloud.cfg = Object.assign({}, Cloud.cfg || {}, {url:'http://localhost:8091', key:'test-anon'}); Cloud.token = async () => 'test-token';
      // the picture tags as they would be after the fix
      const h = make(); await new Promise(r => setTimeout(r, 600));
      const shown = [...h.querySelectorAll('img')].filter(i => i.src.includes('8091') && i.naturalWidth > 0).length;
      const undo = await window.rfInlineImages(h);
      const inlined = [...h.querySelectorAll('img')].filter(i => /^data:image\//.test(i.src)).length;
      const withFix = await pdfImages(h.firstElementChild);
      undo(); const restored = [...h.querySelectorAll('img')].filter(i => i.src.includes('8091')).length; h.remove();
      const h2 = make(true); await new Promise(r => setTimeout(r, 600)); const without = await pdfImages(h2.firstElementChild); h2.remove();
      Cloud.cfg = keep.cfg; Cloud.token = keep.token;
      return {shown, inlined, restored, withFix, without};
    }, S);
    console.log('cloud photos showing in the quotation on screen:', r.shown);
    if(r.shown < 2) errors.push('cloud photos broken on screen');
    console.log('cloud pictures turned into data before the PDF:', r.inlined, '| put back afterwards:', r.restored);
    console.log('PDF size with the photos:', r.withFix, 'bytes | same quotation without photos:', r.without, 'bytes');
    if(r.inlined < 2) errors.push('cloud photos were not inlined');
    if(r.restored < 2) errors.push('original addresses not restored');
    if(!(r.withFix > r.without + 5000)) errors.push('PDF does not carry the photos');
    await browser.close();
  }finally{ stub.kill(); }
  if(errors.length){ console.log('ERRORS: ' + errors.join(' | ')); process.exit(1); }
  console.log('NO ERRORS');
})();
