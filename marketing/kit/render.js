/* Robotik Fleet Manager — social flyer renderer.
   Usage: node render.js posts.json OUTDIR
   posts.json: [{ "id":"d01-fuel", "theme":"ocean|sunset|grape|forest|navy|cherry|teal|indigo",
     "kicker":"Fuel going missing?", "headline":"See every litre, every truck.",
     "sub":"One short line.", "bullets":[["fuel","amber","Flags suspicious fill-ups"], ...up to 3],
     "screen":"fuel" (a file in screens/),
     "format":"portrait" (1080×1350, Facebook/Instagram/LinkedIn) | "story" (1080×1920) | "square" (1080×1080) }]
   Every flyer carries the logo, a big FREE badge, "100% FREE · download and use today", the download link and "Questions or more info? WhatsApp 0803 251 6258".
   Needs Playwright (node) and Chrome; fonts and pictures come from this folder, no internet needed. */
const fs = require('fs'), path = require('path');
let chromium; try{ ({chromium} = require('playwright')); }catch(e){ ({chromium} = require('/home/claude/test/node_modules/playwright')); }
const KIT = __dirname, WA = '0803 251 6258', URL_TXT = 'robotikfix.github.io/robotik-fix-app/fleet';
const G = {
  check:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13l2 2 4-4"/>',
  fuel:'<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="M7 7h5v4H7z"/>',
  tyre:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  send:'<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  people:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20a6 6 0 0 1 12 0M14 20a4.5 4.5 0 0 1 8 0"/>',
  truck:'<rect x="1" y="6" width="14" height="10" rx="1.5"/><path d="M15 9h4l3 3.5V16h-7z"/><circle cx="6" cy="17.5" r="2"/><circle cx="18" cy="17.5" r="2"/>',
  alert:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  wrench:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  money:'<rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="3"/>',
  shield:'<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
  bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4"/>',
  phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  gauge:'<path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 13l4-4"/><circle cx="12" cy="13" r="1.5"/>',
  wa:'<path d="M21 12a9 9 0 0 1-13.5 7.8L3 21l1.3-4.4A9 9 0 1 1 21 12z"/>'
};
const PAL = {orange:['#ffc56b','#ff6a2b'], blue:['#7cb4ff','#2f5bea'], green:['#58e6a9','#0a9a64'], purple:['#c4a2ff','#7c3aed'], pink:['#ff9fcf','#e0337d'], amber:['#ffe07a','#f08c00'], cyan:['#7eeefc','#0891b2'], red:['#ff8f8f','#e11d48'], teal:['#5eead4','#0f766e'], indigo:['#a5b4ff','#4f46e5'], violet:['#e0a8ff','#9333ea']};
const THEMES = {ocean:'linear-gradient(140deg,#0b4f6c 0%,#1f4fd1 55%,#5b2fd6 100%)', sunset:'linear-gradient(140deg,#ff7a2f 0%,#f0466b 50%,#7b3fe4 100%)', grape:'linear-gradient(140deg,#4c1d95 0%,#7c3aed 55%,#db2777 100%)',
  forest:'linear-gradient(140deg,#064e3b 0%,#0f766e 50%,#2563eb 100%)', navy:'linear-gradient(140deg,#1F3864 0%,#2d3fa3 50%,#6d2bd9 100%)', cherry:'linear-gradient(140deg,#9f1239 0%,#E30613 50%,#f97316 100%)',
  teal:'linear-gradient(140deg,#0e7490 0%,#0d9488 50%,#65a30d 100%)', indigo:'linear-gradient(140deg,#312e81 0%,#4338ca 50%,#0891b2 100%)'};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fileUrl = p => 'file://' + path.join(KIT, p);
function badge(icon, pal, s){ const [a, b] = PAL[pal] || PAL.blue;
  return `<span class="b3" style="width:${s}px;height:${s}px;border-radius:${Math.round(s*.3)}px;background:radial-gradient(120% 90% at 30% 18%,rgba(255,255,255,.6) 0,rgba(255,255,255,0) 46%),linear-gradient(150deg,${a},${b});box-shadow:inset 0 3px 2px rgba(255,255,255,.5),inset 0 -5px 4px rgba(0,0,0,.2),0 8px 16px -6px ${b}"><svg viewBox="0 0 24 24" width="${Math.round(s*.58)}" height="${Math.round(s*.58)}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${G[icon] || G.truck}</svg></span>`; }
function html(p){
  const F = {portrait:[1080,1350], story:[1080,1920], square:[1080,1080]}[p.format || 'portrait'];
  const story = p.format === 'story', [W, H] = F;
  const bullets = (p.bullets || []).slice(0, 3).map(([i, c, t]) => `<div class="bl">${badge(i, c, 58)}<span>${esc(t)}</span></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Pop;src:url('${fileUrl('fonts/Poppins-Bold.ttf')}');font-weight:700}
@font-face{font-family:Int;src:url('${fileUrl('fonts/Inter-Medium.otf')}');font-weight:500}
@font-face{font-family:Int;src:url('${fileUrl('fonts/Inter-SemiBold.otf')}');font-weight:600}
@font-face{font-family:Int;src:url('${fileUrl('fonts/Inter-Bold.otf')}');font-weight:700}
*{box-sizing:border-box}body{margin:0}
#r{--s:1;width:${W}px;height:${H}px;position:relative;overflow:hidden;background:${THEMES[p.theme] || THEMES.ocean};padding:${story ? '130px 72px 240px' : '60px 64px'};display:flex;flex-direction:column;gap:calc(var(--s)*24px);color:#fff;font-family:Int,sans-serif}
.blob{position:absolute;border-radius:50%;background:rgba(255,255,255,.08)}
.top{display:flex;align-items:center;gap:20px;position:relative}
.logo{width:84px;height:84px;border-radius:22px;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px -8px rgba(0,0,0,.5);flex:none}
.logo img{width:86%;height:86%;object-fit:contain}
.nm{font-family:Pop;font-size:30px;line-height:1.1}.by{font-size:18px;font-weight:600;opacity:.88}
.free{margin-left:auto;flex:none;width:150px;height:150px;border-radius:50%;transform:rotate(-10deg);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#7a2e00;background:radial-gradient(120% 90% at 30% 20%,rgba(255,255,255,.7) 0,rgba(255,255,255,0) 45%),linear-gradient(150deg,#ffe066,#ff9f1a);box-shadow:inset 0 4px 3px rgba(255,255,255,.6),inset 0 -6px 5px rgba(0,0,0,.18),0 14px 26px -10px rgba(0,0,0,.55),0 0 0 6px rgba(255,255,255,.9)}
.free b{font-family:Pop;font-size:50px;line-height:1;letter-spacing:1.5px;text-shadow:0 2px 0 rgba(255,255,255,.5)}.free i{font-style:normal;font-size:16px;font-weight:700;margin-top:3px}
.kick{align-self:${story ? 'center' : 'flex-start'};position:relative;background:rgba(255,255,255,.18);border:2px solid rgba(255,255,255,.35);border-radius:40px;padding:10px 22px;font-weight:700;font-size:calc(var(--s)*26px)}
h1{margin:0;font-family:Pop;font-size:calc(var(--s)*${story ? 84 : 68}px);line-height:1.05;letter-spacing:-1px;position:relative;${story ? 'text-align:center' : ''}}
.sub{margin:0;font-size:calc(var(--s)*${story ? 31 : 27}px);line-height:1.35;font-weight:500;opacity:.94;position:relative;${story ? 'text-align:center' : ''}}
.body{display:flex;${story ? 'flex-direction:column;align-items:center' : 'align-items:center'};gap:calc(var(--s)*34px);flex:1;min-height:0;position:relative}
.bls{display:flex;flex-direction:column;gap:calc(var(--s)*18px);flex:1;min-width:0;${story ? 'width:100%' : ''}}
.bl{display:flex;align-items:center;gap:18px;font-weight:600;font-size:calc(var(--s)*${story ? 28 : 26}px);line-height:1.25}
.b3{display:inline-flex;align-items:center;justify-content:center;flex:none}
.ph{flex:none;width:calc(var(--s)*${story ? 300 : 300}px);height:calc(var(--s)*${story ? 600 : 600}px);border-radius:40px;background:#111;padding:9px;transform:rotate(${story ? -3 : 4}deg);box-shadow:0 40px 60px -24px rgba(0,0,0,.6),0 0 0 2px rgba(255,255,255,.25)}
.ph img{width:100%;height:100%;object-fit:cover;object-position:top;border-radius:32px;display:block;background:#fff}
.cta{position:relative;display:flex;align-items:center;gap:20px;background:#fff;border-radius:30px;padding:20px 26px;box-shadow:0 20px 40px -20px rgba(0,0,0,.6);color:#1F3864}
.cta .t{font-family:Pop;font-size:30px;line-height:1.1}.cta .t b{color:#E30613;font-size:36px;letter-spacing:.5px}.cta .u{font-size:21px;font-weight:700;color:#3b3f75;margin-top:6px}.cta .w{font-size:21px;font-weight:700;color:#0a6b46;margin-top:3px}
</style></head><body><div id="r">
<div class="blob" style="width:600px;height:600px;right:-130px;top:-170px"></div><div class="blob" style="width:320px;height:320px;left:-110px;bottom:24%"></div>
<div class="top"><div class="logo"><img src="${fileUrl('logo.png')}"></div><div><div class="nm">Robotik Fleet Manager</div><div class="by">by Robotik Fix Automobile Services</div></div><div class="free"><b>FREE</b><i>100% free app</i></div></div>
${p.kicker ? `<div class="kick">${esc(p.kicker)}</div>` : ''}
<h1>${esc(p.headline)}</h1>${p.sub ? `<p class="sub">${esc(p.sub)}</p>` : ''}
<div class="body">${story ? `<div class="ph"><img src="${fileUrl('screens/' + (p.screen || 'dashboard') + '.png')}"></div><div class="bls">${bullets}</div>` : `<div class="bls">${bullets}</div><div class="ph"><img src="${fileUrl('screens/' + (p.screen || 'dashboard') + '.png')}"></div>`}</div>
<div class="cta">${badge('send', 'orange', 64)}<div style="flex:1;min-width:0"><div class="t"><b>100% FREE</b> · download and use today</div><div class="u">Download &amp; use: ${URL_TXT}</div><div class="w">Questions or more info? WhatsApp ${WA}</div></div></div>
</div></body></html>`;
}
(async () => {
  const [, , specFile, out = 'out'] = process.argv; const posts = JSON.parse(fs.readFileSync(specFile, 'utf8')); fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch(fs.existsSync('/usr/bin/google-chrome') ? {executablePath:'/usr/bin/google-chrome', args:['--no-sandbox', '--allow-file-access-from-files']} : {args:['--allow-file-access-from-files']});
  for(const p of posts){
    const [W, H] = {portrait:[1080,1350], story:[1080,1920], square:[1080,1080]}[p.format || 'portrait'];
    const page = await browser.newPage({viewport:{width:W, height:H}});
    const tmp = path.join(KIT, '.tmp-' + p.id + '.html'); fs.writeFileSync(tmp, html(p));
    await page.goto('file://' + tmp); await page.evaluate(() => document.fonts.ready);
    // shrink type and phone until everything fits the frame
    const fit = await page.evaluate(() => { const r = document.getElementById('r'); let s = 1; const over = () => { const b = r.querySelector('.body').getBoundingClientRect(); return r.scrollHeight > r.clientHeight + 1 || [...r.querySelectorAll('.body > *')].some(c => { const k = c.getBoundingClientRect(); return k.bottom > b.bottom + 30 || k.top < b.top - 30; }); };
      while(over() && s > .6){ s -= .03; r.style.setProperty('--s', s); } return {s:+s.toFixed(2), over:over()}; });
    await page.waitForTimeout(150);
    const file = path.join(out, p.id + '.png'); await page.screenshot({path:file}); fs.unlinkSync(tmp); await page.close();
    console.log(file, JSON.stringify(fit));
  }
  await browser.close();
})();
