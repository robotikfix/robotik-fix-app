/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE.
   Moves one app's records from the old address (robotikfix.github.io) to the new one (app.robotikfix.com), on the same phone.
   Every address keeps its own records, so the old page opens this same page at the new address and hands the records over
   (window to window, each side checking the other's exact address). Nothing goes to a server. If the window cannot open,
   the records go through a file locked with a password. The old copy is never erased. What was at the new address before is
   kept, so the move can be undone. No app is running on this page, so nothing can write over the records while they are saved. */
(function(){
'use strict';
var OLD = 'https://robotikfix.github.io', NEW = 'https://app.robotikfix.com';
var APPS = {fleet:['WakaFleet', 'fleet:'], 'fleet-global':['WakaFleet Global', 'fleetg:'], partner:['AikiBridge', 'partner:'], sme:['AikiBridge SME', 'partner:'], garage:['AikiPro', 'garage:'], ac:['CoolKampe', 'acgd']};
// never moved: sign-ins (sign in again), keys tied to this address, wrong-PIN counters, error lists, the copy of cloud records (it comes back after sign-in)
var SKIP_KEY = /^rf3_(team_session|last_active|pinfail_.*|errors|errq|eye|fleet_cloud_reg|partner_cloud_reg|licence_priv)$/, SKIP_DB = /^(robotik_vault|rf3_team_cache)$/;
var app = new URLSearchParams(location.search).get('app') || '', A = Object.prototype.hasOwnProperty.call(APPS, app) ? APPS[app] : null, isOld = location.origin === OLD, isNew = location.origin === NEW, opener0 = window.opener, UNDO_DB = 'robotik_move_undo';
var $ = function(i){ return document.getElementById(i); }, say = function(t, bad){ $('say').textContent = t || ''; $('say').className = bad ? 'e' : ''; }, ttl = function(t){ $('ttl').textContent = t; };
function ui(items){ var b = $('box'); b.textContent = ''; items.forEach(function(x){ if(!x) return; var e = document.createElement(x.t || 'p'); if(x.c) e.className = x.c; if(x.id) e.id = x.id; if(x.href) e.href = x.href; if(x.type) e.type = x.type; if(x.on) e.onclick = x.on; e.textContent = x.x || ''; if(x.kids) x.kids.forEach(function(k){ e.appendChild(k); }); b.appendChild(e); }); }
function field(id, text){ var l = document.createElement('label'); l.className = 'f'; l.htmlFor = id; l.textContent = text; var i = document.createElement('input'); i.type = 'password'; i.id = id; i.autocomplete = 'new-password'; var d = document.createElement('div'); d.appendChild(l); d.appendChild(i); return {t:'div', kids:[d]}; }
function fileBtn(text, fn){ var i = document.createElement('input'); i.type = 'file'; i.id = 'mvFile'; i.onchange = function(){ if(i.files[0]) fn(i.files[0]); }; return {t:'label', c:'b g', x:text, kids:[i]}; }
var pl = function(n, w){ return n + ' ' + w + (n === 1 ? '' : 's'); };

/* ---------- reading and writing this address's storage ---------- */
var P = A && A[1], mine = function(k){ return typeof k === 'string' && k.indexOf(P) === 0; }, bare = function(k){ return P.slice(-1) === ':' ? k.slice(P.length) : k; };
function keys(all){ var o = []; for(var i = 0; i < localStorage.length; i++){ var k = localStorage.key(i); if(mine(k) && (all || !SKIP_KEY.test(bare(k)))) o.push(k); } return o; }
var idb = function(name, ver, up){ return new Promise(function(res, rej){ var q = ver ? indexedDB.open(name, ver) : indexedDB.open(name); q.onupgradeneeded = function(){ if(up) up(q.result); }; q.onsuccess = function(){ res(q.result); }; q.onerror = function(){ rej(q.error); }; q.onblocked = function(){ rej(new Error('Close the app in the other windows, then try again.')); }; }); };

async function dbNames(){ if(P.slice(-1) !== ':') return []; if(!indexedDB.databases) throw new Error('This browser is too old to move photos safely. Update Chrome, then try again.'); return (await indexedDB.databases()).map(function(d){ return d.name; }).filter(function(n){ return mine(n); }); }
async function readDb(name){
  var db = await idb(name), out = {name:name, ver:db.version, stores:[]};
  try{ for(var s of Array.from(db.objectStoreNames)) out.stores.push(await new Promise(function(res, rej){ var st = db.transaction(s).objectStore(s), r = {name:s, keyPath:st.keyPath, auto:st.autoIncrement, rows:[]}, q = st.openCursor(); q.onsuccess = function(){ var c = q.result; if(c){ r.rows.push([c.primaryKey, c.value]); c.continue(); } else res(r); }; q.onerror = function(){ rej(q.error); }; })); } finally{ db.close(); }
  return out;
}
async function pack(){ var ls = {}, dbs = []; keys().forEach(function(k){ ls[k] = localStorage[k]; }); for(var n of await dbNames()) if(!SKIP_DB.test(bare(n))) dbs.push(await readDb(n)); return {fmt:'robotik-move-1', app:app, at:new Date().toISOString(), ls:ls, dbs:dbs}; }
async function waiting(){ var n = P + 'rf3_team_cache'; if((await dbNames()).indexOf(n) < 0) return 0; var d = await readDb(n), o = d.stores.find(function(s){ return s.name === 'outbox'; }); return o ? o.rows.length : 0; }
function tally(ls){ var n = 0, veh = 0, name = ''; Object.keys(ls || {}).forEach(function(k){ var b = bare(k), v; if(!/^(rf3_[a-z_]+|robotik_docs_v1|acgd-docs|acgd2)$/.test(b) || /^rf3_(changelog|techchat|ads.*|migrate_docs|trade_prices|fleet_feed|fcpartners|partner_code|setting|counter)$/.test(b)) return; try{ v = JSON.parse(ls[k]); }catch(e){ return; } if(P === 'acgd'){ n++; return; } if(!Array.isArray(v)) return; var c = v.filter(function(x){ return x && x.id && !x._deleted; }).length; n += c; if(b === 'rf3_truck') veh = c; });
  try{ var s = JSON.parse(ls[P + 'rf3_setting'] || '[]').filter(function(x){ return x && !x._deleted && x.brand; })[0]; name = String(((s.brand.companies || [])[0] || {}).name || s.brand.short || ''); }catch(e){} return {n:n, veh:veh, name:name.slice(0, 80)}; }
var tell = function(t, d){ var ph = (d || []).reduce(function(a, x){ return a + x.stores.reduce(function(b, s){ return b + s.rows.length; }, 0); }, 0); return (t.name ? t.name + ': ' : '') + pl(t.n, 'record') + (t.veh ? ' (' + pl(t.veh, 'vehicle') + ')' : '') + (ph ? ' and ' + pl(ph, 'photo or file').replace('photo or files', 'photos or files') : ''); };
function valid(p){ if(!p || p.fmt !== 'robotik-move-1' || !p.ls || typeof p.ls !== 'object' || !Array.isArray(p.dbs)) throw new Error('These are not Robotik records.'); if(!Object.prototype.hasOwnProperty.call(APPS, p.app) || APPS[p.app][1] !== P) throw new Error('These records belong to another app (' + (Object.prototype.hasOwnProperty.call(APPS, p.app) ? APPS[p.app][0] : '?') + ').');
  var q = {fmt:p.fmt, app:p.app, at:String(p.at), ls:{}, dbs:[]}; Object.keys(p.ls).forEach(function(k){ if(mine(k) && !SKIP_KEY.test(bare(k)) && typeof p.ls[k] === 'string') q.ls[k] = p.ls[k]; }); p.dbs.forEach(function(d){ if(d && mine(d.name) && !SKIP_DB.test(bare(d.name)) && Array.isArray(d.stores)) q.dbs.push(d); }); return q; }
var delDb = function(n){ return new Promise(function(res, rej){ var q = indexedDB.deleteDatabase(n); q.onsuccess = function(){ res(); }; q.onerror = function(){ rej(q.error); }; q.onblocked = function(){ rej(new Error('The app is still open in another window. Close it, then try again.')); }; }); };
async function writeDb(d){ var db = await idb(d.name, Math.max(1, Math.floor(d.ver) || 1), function(x){ d.stores.forEach(function(s){ var o = {}; if(s.keyPath != null) o.keyPath = s.keyPath; if(s.auto) o.autoIncrement = true; x.createObjectStore(s.name, o); }); });
  try{ for(var s of d.stores) await new Promise(function(res, rej){ var t = db.transaction(s.name, 'readwrite'), st = t.objectStore(s.name); s.rows.forEach(function(r){ if(s.keyPath != null) st.put(r[1]); else st.put(r[1], r[0]); }); t.oncomplete = function(){ res(); }; t.onerror = t.onabort = function(){ rej(t.error || new Error('full')); }; }); } finally{ db.close(); } }
async function wipe(){ for(var n of await dbNames()) if(!SKIP_DB.test(bare(n))) await delDb(n); keys().forEach(function(k){ delete localStorage[k]; }); }
async function put(p){ await wipe(); for(var k in p.ls) localStorage[k] = p.ls[k]; for(var d of p.dbs) await writeDb(d);
  for(var k2 in p.ls) if(localStorage[k2] !== p.ls[k2]) throw new Error('A record was not saved correctly.'); for(var d2 of p.dbs){ var r = await readDb(d2.name); d2.stores.forEach(function(s){ var z = r.stores.find(function(x){ return x.name === s.name; }); if(!z || z.rows.length !== s.rows.length) throw new Error('A photo was not saved.'); }); } }
var undoStore = async function(m, fn){ var db = await idb(UNDO_DB, 1, function(x){ x.createObjectStore('u'); }); return new Promise(function(res, rej){ var t = db.transaction('u', m), q = fn(t.objectStore('u')); t.oncomplete = function(){ db.close(); res(q && q.result); }; t.onerror = t.onabort = function(){ db.close(); rej(t.error); }; }); };
/* saves the records; if anything fails, what was here before is put back */
async function save(p){ var before = await pack(); await undoStore('readwrite', function(s){ return s.put(before, P); });
  // a sign-in and the copy of another team's records must not mix with the moved ones
  try{ var c = P + 'rf3_team_cache'; if((await dbNames()).indexOf(c) >= 0) await delDb(c); delete localStorage[P + 'rf3_team_session']; await put(p); }catch(e){ var full = /quota|full/i.test((e && e.name) + ' ' + (e && e.message)); try{ await put(before); }catch(x){ throw new Error('The move stopped and this phone could not put the earlier records back. Do not type anything new. Call Robotik Fix.'); } throw new Error(full ? 'There is not enough space on this phone. Nothing was changed.' : (e.message || 'The records could not be saved.') + ' Nothing was changed.'); } }

/* ---------- the locked file ---------- */
var b64 = function(u){ var s = '', a = new Uint8Array(u); for(var i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); }, un64 = function(t){ return Uint8Array.from(atob(t), function(c){ return c.charCodeAt(0); }); };
async function lockKey(pw, salt){ var k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt:salt, iterations:600000}, k, {name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']); }
async function plain(v){ if(v instanceof Blob) return {__blob:b64(await v.arrayBuffer()), type:v.type}; if(v instanceof ArrayBuffer) return {__buf:b64(v)}; if(ArrayBuffer.isView(v)) return {__buf:b64(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)), u8:1}; if(v instanceof Date) return {__date:v.toISOString()}; if(Array.isArray(v)){ var a = []; for(var x of v) a.push(await plain(x)); return a; } if(v && typeof v === 'object'){ var o = {}; for(var k of Object.keys(v)) o[k] = await plain(v[k]); return o; } return v; }
function rich(v){ if(Array.isArray(v)) return v.map(rich); if(v && typeof v === 'object'){ if(typeof v.__blob === 'string') return new Blob([un64(v.__blob)], {type:String(v.type || '')}); if(typeof v.__buf === 'string') return v.u8 ? un64(v.__buf) : un64(v.__buf).buffer; if(typeof v.__date === 'string') return new Date(v.__date); var o = {}; Object.keys(v).forEach(function(k){ o[k] = rich(v[k]); }); return o; } return v; }
async function toFile(pw){ var p = await pack(), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); p.dbs = await plain(p.dbs); var c = await crypto.subtle.encrypt({name:'AES-GCM', iv:iv}, await lockKey(pw, salt), new TextEncoder().encode(JSON.stringify(p)));
  return new Blob([JSON.stringify({fmt:'robotik-move-file-1', app:app, salt:b64(salt), iv:b64(iv), data:b64(c)})], {type:'application/json'}); }
async function fromFile(f, pw){ var j; try{ j = JSON.parse(await f.text()); }catch(e){} if(!j || j.fmt !== 'robotik-move-file-1') throw new Error('This is not a Robotik move file.'); var t; try{ t = await crypto.subtle.decrypt({name:'AES-GCM', iv:un64(j.iv)}, await lockKey(pw, un64(j.salt)), un64(j.data)); }catch(e){ throw new Error('The password is wrong, or the file is damaged.'); } var p = JSON.parse(new TextDecoder().decode(t)); p.dbs = rich(p.dbs); return p; }

/* ---------- old address: hand over ---------- */
async function oldHome(){
  ttl(A[0]); say(''); var ls = {}; keys().forEach(function(k){ ls[k] = localStorage[k]; }); var dbs = (await pack()).dbs, t = tally(ls), w = await waiting(), back = {t:'a', c:'b g', x:'Back to the app', href:app + '/'}, moved = localStorage['moved:' + app];
  if(w){ ui([{x:pl(w, 'change') + ' on this phone ' + (w === 1 ? 'has' : 'have') + ' not been sent to your team yet.'}, {x:'Open the app with internet on, wait until everything is sent, then come back here.'}, back]); return; }
  ui([{x:'Found on this phone: ' + tell(t, dbs) + '.'}, moved ? {x:'You already moved them on ' + moved + '. Moving again replaces what is in the new app.', c:'e'} : null, {x:'This copies them to the new app on this same phone. The old copy stays here. Nothing is sent to a server.', c:'n'}, {t:'button', id:'mvGo', c:'go', x:'Move my records', on:start}, {t:'button', id:'mvAlt', c:'g', x:'Use a file instead', on:function(){ fileOut(''); }}, back]);
}
function start(){
  var w = window.open(NEW + '/move.html?app=' + app + '&from=old', 'rf-move'), sent = false; if(!w){ fileOut('Your phone blocked the new window.'); return; }
  ttl('Moving…'); say('Opening the new address…'); ui([{x:'Keep this page open. Answer the question on the other page.'}]);
  var t = setTimeout(function(){ if(!sent){ end(); try{ w.close(); }catch(e){} fileOut('The new address did not answer.'); } }, 40000), end = function(){ clearTimeout(t); window.removeEventListener('message', on); };
  async function on(e){ if(e.origin !== NEW || e.source !== w || !e.data || typeof e.data !== 'object') return; var k = e.data.type;
    if(k === 'rf-move-ready' && !sent){ sent = true; clearTimeout(t); try{ say('Copying…'); w.postMessage({type:'rf-move-data', pack:await pack()}, NEW); say('Now look at the other page.'); }catch(x){ end(); fileOut('Copying failed.'); } }
    else if(k === 'rf-move-done'){ end(); done(); } else if(k === 'rf-move-no'){ end(); await oldHome(); say('Not moved. Nothing was changed.'); } else if(k === 'rf-move-failed'){ end(); fileOut(String(e.data.why || '').slice(0, 200)); } }
  window.addEventListener('message', on);
}
function done(){ Object.keys(APPS).forEach(function(k){ if(APPS[k][1] === P) localStorage['moved:' + k] = new Date().toISOString().slice(0, 10); }); ttl('Done ✓'); say('Your records are in the new app.'); ui([{x:'From now on use the new app. In Chrome, open it, tap ⋮, then “Add to Home screen”.'}, {x:'Check your records there first. Keep the old icon until you are sure.', c:'n'}, {t:'a', c:'b go', x:'Open the new app', href:NEW + '/' + app + '/'}]); }
function fileOut(why){
  ttl('Move with a file'); say(why, !!why); ui([{x:'1. Choose a password and save the file.'}, field('p1', 'Password (at least 8 characters)'), field('p2', 'Type it again'), {t:'button', id:'mvSave', c:'go', x:'Save the file', on:async function(){ var a = $('p1').value; if(a.length < 8) return say('Use at least 8 characters.', true); if(a !== $('p2').value) return say('The two passwords are not the same.', true); $('mvSave').disabled = true; say('Making the file…');
      try{ var u = URL.createObjectURL(await toFile(a)), l = document.createElement('a'); l.href = u; l.download = 'robotik_move_' + app + '_' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function(){ URL.revokeObjectURL(u); }, 60000); say('The file is in your Downloads. Do not lose the password.'); }catch(e){ say('The file could not be made: ' + e.message, true); } $('mvSave').disabled = false; }},
    {x:'2. Open the new address and choose that file.'}, {t:'a', c:'b', x:'Open the new address', href:NEW + '/move.html?app=' + app}, {t:'button', c:'g', x:'Back', on:oldHome}]);
}

/* ---------- new address: receive ---------- */
async function ask(p, no, yes){
  p = valid(p); var here = {}; keys().forEach(function(k){ here[k] = localStorage[k]; }); var h = tally(here), team = !!here[P + 'rf3_team_db'], w = await waiting();
  if(!Object.keys(p.ls).length) throw new Error('There are no records to move.'); if(w) throw new Error('The app here has ' + pl(w, 'change') + ' not sent to your team yet. Open it with internet on first.');
  ttl('Save these records here?'); say(''); ui([{x:tell(tally(p.ls), p.dbs) + '.'}, h.n || team ? {x:'Warning: the new app on this phone already ' + (h.n ? 'has ' + tell(h) : 'is connected to a team') + '. This will be replaced. You can undo it afterwards.', c:'e'} : null, {x:'First close ' + A[0] + ' if it is open in another window.', c:'n'},
    {t:'button', id:'mvYes', c:h.n || team ? 'r' : 'go', x:h.n || team ? 'Yes, replace them' : 'Yes, save them here', on:async function(){ $('mvYes').disabled = $('mvNo').disabled = true; say('Saving…'); try{ await save(p); yes(); await fin(h.n || team); }catch(e){ ttl('Not moved'); say(e.message, true); ui([{x:'Your records are still safe in the old app.'}, {t:'a', c:'b g', x:'Open the new app', href:app + '/'}]); if(no) no(e.message); } }},
    {t:'button', id:'mvNo', c:'g', x:'No, change nothing', on:function(){ if(no) no(''); newHome(); say('Nothing was changed.'); }}]);
}
async function fin(had){ ttl('Done ✓'); say('Your records are saved here.'); var c = !!localStorage[P + 'rf3_team_db']; ui([c ? {x:'Sign in again with your email and password. Your team records will come back by themselves.'} : null, {t:'a', c:'b go', x:'Open ' + A[0], href:app + '/'}, had ? {t:'button', id:'mvUndo', c:'g', x:'Undo: put back what was here before', on:undo} : null]); }
async function undo(){ try{ var u = await undoStore('readonly', function(s){ return s.get(P); }); if(!u) throw new Error('There is nothing to put back.'); $('mvUndo').disabled = true; await put(u); await undoStore('readwrite', function(s){ return s.delete(P); }); ttl('Put back ✓'); say('The new app is as it was before.'); ui([{t:'a', c:'b go', x:'Open ' + A[0], href:app + '/'}]); }catch(e){ say(e.message, true); } }
function newHome(){
  ttl(A[0]); ui([{x:'Bring your records from the old app with the file you saved there.'}, field('p3', 'Password of the file'), fileBtn('Choose the file', async function(f){ var i = $('mvFile'); if(!$('p3').value){ say('Type the password first, then choose the file again.', true); i.value = ''; return; } say('Opening the file…'); try{ await ask(await fromFile(f, $('p3').value), null, function(){}); }catch(e){ say(e.message, true); if($('mvFile')) $('mvFile').value = ''; } }), {t:'a', c:'b g', x:'Open ' + A[0], href:app + '/'}]);
  undoStore('readonly', function(s){ return s.get(P); }).then(function(u){ if(u && Object.keys(u.ls).length && !$('mvUndo') && $('p3')){ var b = document.createElement('button'); b.id = 'mvUndo'; b.className = 'g'; b.textContent = 'Undo the last move'; b.onclick = undo; $('box').appendChild(b); } }).catch(function(){});
}
function receive(){
  ttl(A[0]); say('Waiting for the old app…'); ui([]); var got = false, reply = function(o){ try{ opener0.postMessage(o, OLD); }catch(e){} };
  window.addEventListener('message', async function(e){ if(e.origin !== OLD || e.source !== opener0 || got || !e.data || e.data.type !== 'rf-move-data') return; got = true;
    try{ await ask(e.data.pack, function(why){ reply(why ? {type:'rf-move-failed', why:why} : {type:'rf-move-no'}); }, function(){ reply({type:'rf-move-done'}); }); }catch(x){ ttl('Not moved'); say(x.message, true); ui([]); reply({type:'rf-move-failed', why:x.message}); } });
  reply({type:'rf-move-ready'}); setTimeout(function(){ if(!got){ newHome(); say('The old app did not answer. You can use a file.', true); } }, 30000);
}
(async function(){
  if(!A){ ttl('Which app?'); say(''); ui(Object.keys(APPS).map(function(k){ return {t:'a', c:'b', x:APPS[k][0], href:'move.html?app=' + k}; })); return; }
  if(!isOld && !isNew){ ttl('Nothing to move'); say('This page works only at the Robotik addresses.'); return; }
  try{ if(isOld) await oldHome(); else if(opener0 && /[?&]from=old\b/.test(location.search)) receive(); else newHome(); }catch(e){ ttl('Something went wrong'); say(e.message, true); }
})();
})();
