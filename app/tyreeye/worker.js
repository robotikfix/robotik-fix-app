/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE.
   Reads the writing in a photo, on this device (PP-OCRv3 through ONNX Runtime Web; licences in NOTICE.txt).
   in:  {id, w, h, rgba}      out: {id, lines:[{t, c, x, y, w, h}]} | {id, error} | {load:0..1} */
/* global ort */
const HERE = new URL('../app/tyreeye/', self.location.href).href;   // started by fleet/eye.js and fleet-global/eye.js, so the app's offline store also serves it
importScripts(HERE + 'ort.wasm.min.js');
const FILES = [['det.onnx', 2432], ['rec.onnx', 10690], ['ort-wasm-simd-threaded.wasm', 10983], ['keys.txt', 26]], ALL = FILES.reduce((a, f) => a + f[1], 0) * 1024;
let ready = null;
async function start(){
  const got = {}, seen = {};
  await Promise.all(FILES.map(async ([f]) => {
    const r = await fetch(HERE + f); if(!r.ok) throw new Error('download');
    const parts = []; seen[f] = 0;
    if(r.body && r.body.getReader){ const rd = r.body.getReader(); for(;;){ const {done, value} = await rd.read(); if(done) break; parts.push(value); seen[f] += value.length; postMessage({load:Math.min(0.99, Object.values(seen).reduce((a, b) => a + b, 0) / ALL)}); } }
    else parts.push(new Uint8Array(await r.arrayBuffer()));
    got[f] = new Uint8Array(await new Blob(parts).arrayBuffer());
  }));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = HERE; ort.env.wasm.wasmBinary = got['ort-wasm-simd-threaded.wasm'].buffer;
  const o = {executionProviders:['wasm']};
  const det = await ort.InferenceSession.create(got['det.onnx'], o), rec = await ort.InferenceSession.create(got['rec.onnx'], o);
  postMessage({load:1});
  return {det, rec, keys:[''].concat(new TextDecoder().decode(got['keys.txt']).split('\n'), [' '])};
}
const grayTo3 = (g, w, h) => { const o = new Uint8ClampedArray(w * h * 3); for(let i = 0; i < w * h; i++) o[i * 3] = o[i * 3 + 1] = o[i * 3 + 2] = g[i]; return o; };
function bgr(rgba, w, h){ const o = new Uint8ClampedArray(w * h * 3); for(let i = 0; i < w * h; i++){ o[i * 3] = rgba[i * 4 + 2]; o[i * 3 + 1] = rgba[i * 4 + 1]; o[i * 3 + 2] = rgba[i * 4]; } return o; }
// black letters on black rubber: compare each point with its own surroundings
function lift(p, w, h){
  const g = new Float32Array(w * h), S = new Float64Array((w + 1) * (h + 1)), Q = new Float64Array((w + 1) * (h + 1)), R = Math.max(12, Math.round(Math.min(w, h) / 24)), out = new Uint8ClampedArray(w * h);
  for(let i = 0; i < w * h; i++) g[i] = 0.114 * p[i * 3] + 0.587 * p[i * 3 + 1] + 0.299 * p[i * 3 + 2];
  for(let y = 0; y < h; y++){ let a = 0, b = 0; for(let x = 0; x < w; x++){ const v = g[y * w + x]; a += v; b += v * v; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + a; Q[(y + 1) * (w + 1) + x + 1] = Q[y * (w + 1) + x + 1] + b; } }
  for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){ const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1), n = (x1 - x0) * (y1 - y0), W = w + 1;
    const m = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / n, q = (Q[y1 * W + x1] - Q[y0 * W + x1] - Q[y1 * W + x0] + Q[y0 * W + x0]) / n;
    out[y * w + x] = 118 + (g[y * w + x] - m) / (Math.sqrt(Math.max(0, q - m * m)) + 6) * 48; }
  return grayTo3(out, w, h);
}
function sample(p, w, h, x, y, k){ if(x < 0) x = 0; else if(x > w - 1) x = w - 1; if(y < 0) y = 0; else if(y > h - 1) y = h - 1; const x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1), fx = x - x0, fy = y - y0;
  return (p[(y0 * w + x0) * 3 + k] * (1 - fx) + p[(y0 * w + x1) * 3 + k] * fx) * (1 - fy) + (p[(y1 * w + x0) * 3 + k] * (1 - fx) + p[(y1 * w + x1) * 3 + k] * fx) * fy; }
function hull(P){ P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = L => { const H = []; for(const p of L){ while(H.length > 1 && cr(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); } H.pop(); return H; }; return half(P).concat(half(P.slice().reverse())); }
function minRect(H){ let best = null; for(let i = 0; i < H.length; i++){ const a = H[i], b = H[(i + 1) % H.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(t), s = Math.sin(t); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for(const p of H){ const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; if(u < u0) u0 = u; if(u > u1) u1 = u; if(v < v0) v0 = v; if(v > v1) v1 = v; }
    const A = (u1 - u0) * (v1 - v0); if(!best || A < best.A) best = {A, t, cx:(u0 + u1) / 2 * c - (v0 + v1) / 2 * s, cy:(u0 + u1) / 2 * s + (v0 + v1) / 2 * c, w:u1 - u0, h:v1 - v0}; } return best; }
async function find(S, p, w, h){
  let k = Math.min(w, h) < 736 ? 736 / Math.min(w, h) : 1; if(Math.max(w, h) * k > 1920) k = 1920 / Math.max(w, h);
  const W = Math.max(32, Math.round(w * k / 32) * 32), H = Math.max(32, Math.round(h * k / 32) * 32), M = [0.485, 0.456, 0.406], D = [0.229, 0.224, 0.225], x = new Float32Array(3 * W * H);
  for(let c = 0; c < 3; c++) for(let j = 0; j < H; j++) for(let i = 0; i < W; i++) x[(c * H + j) * W + i] = (sample(p, w, h, (i + 0.5) * w / W - 0.5, (j + 0.5) * h / H - 0.5, c) / 255 - M[c]) / D[c];
  const m = Object.values(await S.det.run({x:new ort.Tensor('float32', x, [1, 3, H, W])}))[0].data, on = new Uint8Array(W * H);
  for(let j = 0; j < H; j++) for(let i = 0; i < W; i++) if(m[j * W + i] > 0.3){ on[j * W + i] = 1; if(i + 1 < W) on[j * W + i + 1] = 1; if(j + 1 < H){ on[(j + 1) * W + i] = 1; if(i + 1 < W) on[(j + 1) * W + i + 1] = 1; } }
  const out = [], st = [];
  for(let s = 0; s < W * H; s++) if(on[s] === 1){ let n = 0, sum = 0; const E = new Map(); st.push(s); on[s] = 2;
    while(st.length){ const q = st.pop(), i = q % W, j = (q / W) | 0; n++; sum += m[q]; const e = E.get(j); if(!e) E.set(j, [i, i]); else { if(i < e[0]) e[0] = i; if(i > e[1]) e[1] = i; }
      for(let a = -1; a < 2; a++) for(let b = -1; b < 2; b++){ const y = j + a, z = i + b; if(y >= 0 && y < H && z >= 0 && z < W && on[y * W + z] === 1){ on[y * W + z] = 2; st.push(y * W + z); } } }
    if(n < 24 || sum / n < 0.42) continue;
    const P = []; E.forEach((e, j) => { P.push([e[0], j], [e[0], j + 1], [e[1] + 1, j], [e[1] + 1, j + 1]); });
    const r = minRect(hull(P)); if(!r || Math.min(r.w, r.h) < 3) continue; const d = r.w * r.h * 1.6 / (2 * (r.w + r.h)); r.w += 2 * d; r.h += 2 * d;
    if(r.h > r.w * 1.2){ const z = r.w; r.w = r.h; r.h = z; r.t += Math.PI / 2; }
    while(r.t > Math.PI / 2) r.t -= Math.PI; while(r.t <= -Math.PI / 2) r.t += Math.PI;
    const ax = w / W, ay = h / H, dx = Math.cos(r.t) * ax, dy = Math.sin(r.t) * ay, ex = -Math.sin(r.t) * ax, ey = Math.cos(r.t) * ay;
    out.push({cx:r.cx * ax, cy:r.cy * ay, w:r.w * Math.hypot(dx, dy), h:r.h * Math.hypot(ex, ey), t:Math.atan2(dy, dx), n}); }
  return out.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 40);
}
async function read(S, p, w, h, b, flip){
  const H = 48, W = Math.max(48, Math.min(960, Math.ceil(H * b.w / b.h))), T = Math.max(320, W), x = new Float32Array(3 * H * T), t = b.t + (flip ? Math.PI : 0), c = Math.cos(t), s = Math.sin(t);
  for(let j = 0; j < H; j++) for(let i = 0; i < W; i++){ const u = ((i + 0.5) / W - 0.5) * b.w, v = ((j + 0.5) / H - 0.5) * b.h, X = b.cx + u * c - v * s, Y = b.cy + u * s + v * c; for(let k = 0; k < 3; k++) x[(k * H + j) * T + i] = sample(p, w, h, X, Y, k) / 127.5 - 1; }
  const r = Object.values(await S.rec.run({x:new ort.Tensor('float32', x, [1, 3, H, T])}))[0], [, L, C] = r.dims, d = r.data; let last = 0, out = '', sum = 0, n = 0;
  for(let i = 0; i < L; i++){ let m = 0, a = 0; for(let q = 0; q < C; q++){ const z = d[i * C + q]; if(z > m){ m = z; a = q; } } if(a && a !== last){ out += S.keys[a] || ''; sum += m; n++; } last = a; }
  return {t:out, c:n ? sum / n : 0};
}
async function run(S, e){
  const p0 = bgr(e.rgba, e.w, e.h), lines = [];
  for(const p of [p0, lift(p0, e.w, e.h)]) for(const b of await find(S, p, e.w, e.h)){
    let r = await read(S, p, e.w, e.h, b, false); if(r.c < 0.9){ const f = await read(S, p, e.w, e.h, b, true); if(f.c > r.c + 0.03) r = f; }
    if(r.c >= 0.5 && r.t.trim().length > 1) lines.push({t:r.t.trim(), c:Math.round(r.c * 100) / 100, x:Math.round(b.cx), y:Math.round(b.cy), w:Math.round(b.w), h:Math.round(b.h)}); }
  return lines;
}
self.onmessage = async ev => { const e = ev.data; try{ if(!ready) ready = start(); const S = await ready; if(e.warm) return postMessage({id:e.id, lines:[]}); postMessage({id:e.id, lines:await run(S, e)}); }
  catch(x){ const dl = /download|fetch|network|load/i.test(x.message || ''); ready = dl ? null : ready; postMessage({id:e.id, error:dl ? 'download' : 'read', why:String(x.message || x).slice(0, 200)}); } };
