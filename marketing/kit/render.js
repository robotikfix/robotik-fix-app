/* Robotik Fleet Manager — social flyer renderer (v2: navy + lime "Fleet Manager" look).
   Usage: node render.js posts.json OUTDIR   → OUTDIR/<id>.png
   posts.json: [{
     "id": "2026-12-04-a-logbook",
     "format": "portrait" (1080×1350: Facebook, Instagram, LinkedIn) | "square" (1080×1080) | "story" (1080×1920: Stories, WhatsApp Status),
     "accent": "lime" | "orange" | "cyan"      (main highlight colour; default lime),
     "title": ["FLEET", "MANAGER"]              (two lines; or ["FLEET MANAGEMENT", "SOFTWARE"]),
     "tagline": "Manage your entire vehicle fleet digitally",   (the renderer adds "100% FREE!")
     "sticker": "FREE FLEET MANAGEMENT SOFTWARE",
     "band": "NO MORE MANUAL DRIVER LOGBOOKS!",                  (the day's big message)
     "bandSide": "Everything is captured, tracked and reported digitally.",
     "cars": "A" | "B" | "C",                                    (photo strip in cars/)
     "laptop": "dashboard", "tablet": "reports", "phone": "vehicles",   (desk/, tab/, screens/)
     "features": ["inspect","maint","fuel","trips","tyres","accident","repairs","reports","drivers","budget"]  (order/selection; max 10; also "clock", "papers")
   }]
   Every flyer: Robotik Fix logo, 100% FREE, "From 2 vehicles to hundreds", works on all devices,
   "Request your FREE installation code" + WhatsApp 0803 251 6258, and the download link. */
const fs = require('fs'), path = require('path');
let chromium; try{ ({chromium} = require('playwright')); }catch(e){ ({chromium} = require('/home/claude/test/node_modules/playwright')); }
const KIT = __dirname, WA = '0803 251 6258', LINK = 'robotikfix.github.io/robotik-fix-app/fleet';
const fu = p => 'file://' + path.join(KIT, p);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const I = {
  inspect:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13l2 2 4-4"/>',
  maint:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  fuel:'<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><path d="M7 7h5v4H7z"/>',
  trips:'<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
  tyres:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/>',
  accident:'<path d="M3 16v-4l2-5h9l2 5v4z"/><circle cx="6.5" cy="16.5" r="1.5"/><circle cx="12.5" cy="16.5" r="1.5"/><path d="M19 4l2 4h-4zM19 10v.01"/>',
  repairs:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  reports:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  drivers:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20a6 6 0 0 1 12 0M14 20a4.5 4.5 0 0 1 8 0"/>',
  budget:'<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  papers:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  phone:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', tablet:'<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/>',
  laptop:'<rect x="4" y="4" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>', desktop:'<rect x="2" y="3" width="20" height="13" rx="1.5"/><path d="M8 21h8M12 16v5"/>',
  wa:'<path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.4L3 20.3l1.4-4.6A8.5 8.5 0 1 1 20.5 11.6z"/><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2.1-1-1 1c-1.2-.6-2.2-1.6-2.8-2.8l1-1-1-2.1z" fill="currentColor" stroke="none"/>'
};
const FEAT = {inspect:['inspect','Daily Vehicle Inspections'], maint:['maint','Preventive Maintenance & Reminders'], fuel:['fuel','Fuel Consumption & Expenses'], trips:['trips','Trip & Mileage Records'],
  tyres:['tyres','Tyre Management & Life Cycle'], accident:['accident','Breakdown & Accident Reports'], repairs:['repairs','Repair History & Service Costs'], reports:['reports','Fleet Performance Reports'],
  drivers:['drivers','Driver Management & Performance'], budget:['budget','Cost Control & Budgeting'], clock:['clock','Driver Time Clock & Fatigue Alerts'], papers:['papers','Vehicle Papers & Expiry Alerts']};
const ACC = {lime:['#b6f22e', '#0a1f52'], orange:['#ffb020', '#0a1f52'], cyan:['#3ee6ff', '#0a1f52']};
const svg = (k, s, col) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="${col || 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none;color:${col || 'currentColor'}">${I[k] || ''}</svg>`;
function devices(p, sc){
  const lap = fu('desk/' + (p.laptop || 'dashboard') + '.png'), tab = fu('tab/' + (p.tablet || 'reports') + '.png'), ph = fu('screens/' + (p.phone || 'vehicles') + '.png');
  const L = Math.round(470 * sc), T = Math.round(205 * sc), P = Math.round(122 * sc);
  return `<div class="dev" style="width:${L}px">
    <div class="lap"><div class="scr" style="height:${Math.round(L * .6)}px"><img src="${lap}"></div><div class="base"></div></div>
    <div class="tab" style="width:${T}px;height:${Math.round(T * 1.35)}px;right:${-Math.round(T * .55)}px;bottom:${Math.round(-10 * sc)}px"><img src="${tab}"></div>
    <div class="ph" style="width:${P}px;height:${Math.round(P * 2.1)}px;left:${-Math.round(P * .6)}px;bottom:${Math.round(-18 * sc)}px"><img src="${ph}"></div></div>`;
}
function html(p){
  const fmt = p.format || 'portrait', [W, H] = {portrait:[1080, 1350], square:[1080, 1080], story:[1080, 1920]}[fmt];
  const [A, N] = ACC[p.accent] || ACC.lime, story = fmt === 'story', sq = fmt === 'square';
  const title = p.title || ['FLEET', 'MANAGER'];
  const feats = (p.features || ['inspect', 'maint', 'fuel', 'trips', 'tyres', 'accident', 'repairs', 'reports', 'drivers', 'budget']).map(k => FEAT[k]).filter(Boolean).slice(0, sq ? 5 : 10);
  const cars = fu('cars/' + (p.cars || 'A') + '.png');
  const featHtml = `<div class="feat">${feats.map(([ic, t]) => `<div class="f">${svg(ic, story ? 50 : sq ? 42 : 44, N)}<span>${esc(t)}</span></div>`).join('')}</div>`;
  const devRow = `<div class="devrow"><div class="pill">WORKS ON ALL YOUR DEVICES</div>${[['phone', 'Android'], ['phone', 'iPhone'], ['tablet', 'Tablet'], ['laptop', 'Laptop'], ['desktop', 'Desktop']].map(([i, t]) => `<div class="di">${svg(i, story ? 44 : 36, '#fff')}<span>${t}</span></div>`).join('')}</div>`;
  const foot = `<div class="foot"><div class="wa">${svg('wa', story ? 64 : 54, '#fff')}</div><div class="req">Request your <b>FREE</b><br>installation code today!</div><div class="num"><small>WhatsApp:</small>${WA}</div></div><div class="link">Download &amp; use: ${LINK} &nbsp;·&nbsp; Questions? WhatsApp ${WA}</div>`;
  const band = p.band ? `<div class="band"><div class="bt">${esc(p.band)}</div>${p.bandSide && !sq ? `<div class="bs">${esc(p.bandSide)}</div>` : ''}</div>` : '';
  const avail = story ? 1000 : sq ? 606 : 594, longest = story ? (title[0] + ' ' + (title[1] || '')).length : Math.max(...title.map(t => t.length));
  const T1 = Math.min(story ? 112 : sq ? 88 : 108, Math.floor(avail / (longest * .6)));
  const css = `
@font-face{font-family:Pop;src:url('${fu('fonts/Poppins-Bold.ttf')}');font-weight:700}
@font-face{font-family:Pop;src:url('${fu('fonts/Poppins-BoldItalic.ttf')}');font-weight:700;font-style:italic}
@font-face{font-family:Int;src:url('${fu('fonts/Inter-SemiBold.otf')}');font-weight:600}
@font-face{font-family:Int;src:url('${fu('fonts/Inter-Bold.otf')}');font-weight:700}
*{box-sizing:border-box}body{margin:0}
#r{width:${W}px;height:${H}px;position:relative;overflow:hidden;font-family:Int,sans-serif;color:#fff;background:radial-gradient(120% 60% at 80% 0%,#173c8f 0,#0a1f52 55%,#071640 100%);display:flex;flex-direction:column}
.hero{position:relative;height:${story ? 985 : sq ? 560 : 742}px;flex:none}
.wp{position:absolute;left:0;top:0;width:${story ? W : sq ? 430 : 440}px;height:${story ? 290 : sq ? 250 : 300}px;background:#fff;${story ? 'border-radius:0 0 50% 50% / 0 0 30% 30%' : 'clip-path:polygon(0 0,100% 0,80% 100%,0 100%)'}}
.redline{position:absolute;${story ? 'display:none' : `left:${sq ? 438 : 448}px;top:0;width:12px;height:${sq ? 250 : 300}px;background:#E30613;transform-origin:top;transform:skewX(-${sq ? 19 : 16}deg)`}}
.logo{position:absolute;${story ? 'left:50%;margin-left:-125px;top:12px;width:250px' : sq ? 'left:24px;top:14px;width:290px' : 'left:26px;top:16px;width:320px'}}
.head{position:absolute;${story ? 'left:40px;right:40px;top:300px;text-align:center' : sq ? 'left:450px;right:24px;top:20px' : 'left:460px;right:26px;top:24px'};z-index:3}
.ttl{font-family:Pop;font-style:italic;font-weight:700;line-height:.92;letter-spacing:-2px;text-shadow:0 4px 14px rgba(0,0,0,.35)}
.ttl span{font-size:${T1}px;white-space:nowrap;display:${story ? 'inline' : 'block'}}.ttl .b{color:${A}}${story ? '.ttl .b{margin-left:20px}' : ''}
.tag{margin-top:${story ? 16 : 12}px;font-family:Pop;font-style:italic;font-size:${story ? 34 : sq ? 24 : 28}px;line-height:1.3;text-transform:uppercase}
.tag b{display:inline-block;background:${A};color:${N};border-radius:40px;padding:2px 20px;margin-top:6px;font-size:1.2em}
.stk{position:absolute;${story ? 'display:none' : sq ? 'left:22px;top:272px;width:290px' : 'left:24px;top:318px;width:320px'};background:${A};color:${N};font-family:Pop;font-style:italic;font-size:${sq ? 32 : 37}px;line-height:1;padding:16px 20px;border-radius:14px;transform:rotate(-6deg);box-shadow:0 18px 30px -14px rgba(0,0,0,.7);text-transform:uppercase;z-index:3}
.cars{position:absolute;left:0;right:0;${story ? 'top:515px;height:230px' : sq ? 'top:236px;height:200px' : 'top:330px;height:230px'};background:url('${cars}') center/cover;-webkit-mask-image:linear-gradient(transparent 0,#000 15%,#000 82%,transparent 100%)}
.from{position:absolute;${story ? 'display:none' : sq ? 'left:22px;top:455px;width:360px' : 'left:26px;top:590px;width:360px'};font-family:Pop;font-style:italic;font-size:${sq ? 33 : 40}px;line-height:1.05;text-shadow:0 3px 10px rgba(0,0,0,.45);z-index:3}
.from em{font-style:inherit;color:${A}}
.devwrap{position:absolute;${story ? 'left:300px;top:650px' : sq ? 'left:500px;top:330px' : 'left:470px;top:430px'};z-index:2}
.dev{position:relative}
.lap .scr{border:10px solid #121418;border-bottom-width:12px;border-radius:14px 14px 4px 4px;overflow:hidden;background:#fff;box-shadow:0 30px 50px -24px rgba(0,0,0,.8)}
.lap img,.tab img,.ph img{width:100%;height:100%;object-fit:cover;object-position:top left;display:block}
.lap .base{height:16px;margin:0 -9%;background:linear-gradient(#eef1f6,#9aa3b2);border-radius:0 0 18px 18px}
.tab{position:absolute;background:#121418;padding:8px;border-radius:22px;transform:rotate(4deg);box-shadow:0 30px 50px -20px rgba(0,0,0,.8)}
.tab img{border-radius:14px}
.ph{position:absolute;background:#121418;padding:6px;border-radius:22px;transform:rotate(-4deg);box-shadow:0 30px 50px -20px rgba(0,0,0,.8)}
.ph img{border-radius:16px}
.low{flex:1;min-height:0;display:flex;flex-direction:column;gap:${story ? 18 : sq ? 14 : 12}px;padding:${story ? '0 40px 30px' : '0 30px 20px'};position:relative}
.band{display:flex;align-items:center;gap:24px;background:${A};color:${N};margin:0 -30px;padding:${story ? '22px 50px' : '14px 46px'};clip-path:polygon(1.5% 0,100% 8%,98.5% 100%,0 90%)}
.bt{font-family:Pop;font-style:italic;font-size:${story ? 48 : sq ? 34 : 40}px;line-height:1.02;text-transform:uppercase;flex:1.35}
.bs{font-family:Pop;font-style:italic;font-size:${story ? 28 : 24}px;line-height:1.15;flex:1;border-left:3px solid ${N};padding-left:22px}
.feat{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:#fff;color:${N};border-radius:22px;padding:${story ? '16px 12px' : '10px'};box-shadow:0 18px 30px -18px rgba(0,0,0,.7)}
.f{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:${story ? '10px 6px' : '6px 5px'};font-weight:700;font-size:${story ? 21 : sq ? 16 : 17}px;line-height:1.15;border-right:1px solid #dde3ee}
.f:nth-child(5n){border-right:0}.f:nth-child(n+6){border-top:1px solid #dde3ee}
.devrow{display:flex;align-items:center;gap:${story ? 18 : 12}px}
.pill{background:${A};color:${N};font-family:Pop;font-style:italic;font-size:${story ? 27 : 22}px;padding:9px 20px;border-radius:40px;line-height:1.05;flex:none;max-width:${story ? 330 : 260}px}
.di{display:flex;flex-direction:column;align-items:center;gap:3px;font-weight:700;font-size:${story ? 20 : 16}px;flex:1}
.foot{display:flex;align-items:center;gap:20px;background:#061236;margin:auto -${story ? 40 : 30}px 0;padding:${story ? '22px 40px' : '14px 30px'}}
.wa{width:${story ? 100 : 82}px;height:${story ? 100 : 82}px;border-radius:50%;background:#25D366;display:flex;align-items:center;justify-content:center;flex:none;box-shadow:0 0 0 5px rgba(255,255,255,.9)}
.req{font-family:Pop;font-style:italic;font-size:${story ? 34 : sq ? 25 : 29}px;line-height:1.12;flex:1}.req b{color:${A}}
.num{background:${A};color:${N};border-radius:24px;padding:10px 22px;font-family:Pop;font-style:italic;font-size:${story ? 50 : sq ? 38 : 42}px;line-height:1;flex:none}
.num small{display:block;font-size:.5em;margin-bottom:3px}
.link{text-align:center;white-space:nowrap;font-weight:700;font-size:${story ? 20 : 17}px;opacity:.92;margin-top:-${story ? 12 : 8}px}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="r">
<div class="hero"><div class="cars"></div><div class="wp"></div><div class="redline"></div><img class="logo" src="${fu('logo.png')}">
<div class="head"><div class="ttl"><span class="a">${esc(title[0])}</span> <span class="b">${esc(title[1] || '')}</span></div>
<div class="tag">${esc(p.tagline || 'Manage your entire vehicle fleet digitally')}<br><b>100% FREE!</b></div></div>
${p.sticker ? `<div class="stk">${esc(p.sticker)}</div>` : ''}
<div class="from">From <em>2 Vehicles</em> to <em>Hundreds</em> of Vehicles</div>
<div class="devwrap">${devices(p, story ? 1.05 : sq ? .72 : .92)}</div></div>
<div class="low">${band}${story ? `<div style="text-align:center;font-family:Pop;font-style:italic;font-size:42px;line-height:1.05">From <span style="color:${A}">2 vehicles</span> to <span style="color:${A}">hundreds</span> of vehicles</div>` : ''}${featHtml}${devRow}${foot}</div>
</div></body></html>`;
}
(async () => {
  const [, , specFile, out = 'out'] = process.argv; const posts = JSON.parse(fs.readFileSync(specFile, 'utf8')); fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch(fs.existsSync('/usr/bin/google-chrome') ? {executablePath:'/usr/bin/google-chrome', args:['--no-sandbox', '--allow-file-access-from-files']} : {args:['--allow-file-access-from-files']});
  for(const p of posts){
    const [W, H] = {portrait:[1080, 1350], square:[1080, 1080], story:[1080, 1920]}[p.format || 'portrait'];
    const page = await browser.newPage({viewport:{width:W, height:H}});
    const tmp = path.join(KIT, '.tmp-' + p.id + '.html'); fs.writeFileSync(tmp, html(p));
    await page.goto('file://' + tmp); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
    const over = await page.evaluate(() => { const l = document.querySelector('.low'); return l.scrollHeight - l.clientHeight; });
    const file = path.join(out, p.id + '.png'); await page.screenshot({path:file}); fs.unlinkSync(tmp); await page.close();
    console.log(file, over > 2 ? 'TOO TALL by ' + over + 'px: shorten the band text or use fewer features' : 'ok');
  }
  await browser.close();
})();
