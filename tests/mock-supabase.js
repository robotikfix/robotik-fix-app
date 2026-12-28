// Minimal stand-in for Supabase Auth + PostgREST, mirroring supabase-setup.sql rules, for browser tests.
const http = require('http');
const lock = {on:false, noSign:false, asked:0, refused:0, token:k => 't' + require('crypto').createHash('sha256').update('sign ' + k).digest('hex').slice(0, 20)};
const signJson = o => lock.on ? JSON.parse(JSON.stringify(o).replace(/"(https?:\/\/[^/"]+\/storage\/v1\/object\/)public(\/rf-media\/([A-Za-z0-9_./-]+))"/g, (m, a, b, k) => '"' + a + 'sign' + b + '?token=' + lock.token(k) + '"')) : o;
const media = new Map(), portalHits = [];
const regKey = p => String(p || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const nameKey = p => String(p || '').toLowerCase().replace(/&/g, 'and').replace(/\b(limited|ltd|plc|nig|nigeria)\b/g, '').replace(/[^a-z0-9]/g, '');
const users = [], staff = [], records = new Map(), conflicts = [], adverts = [], pay = {intents:[], ledger:[], reviews:[], reconcileCalls:0}, counters = new Map(), porders = [], pub = new Map(), approvals = new Map(), fc = {reg:'RFC-0123456789ABCDEF01234567', codes:new Map(), invites:new Map(), fleetName:''}, pkeys = [], pquotes = [], fdue = new Map(), smestats = [], smejoins = [];
let seq = 0;
const tok = u => 'tok_' + u.id;
const userByTok = h => { const m = /Bearer tok2?_(\S+)/.exec(h || ''); return m ? users.find(u => u.id === m[1]) : null; };
// v10.6.4 two-step sign-in (Supabase Auth MFA stand-in): real TOTP codes; access needs a code-confirmed session when required
const mfa = {required:false, factors:[], challenges:new Map()}; let curAal = 'aal1';
const b32 = s => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '', out = []; for(const c of s.replace(/=+$/, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); for(let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const totp = (secret, t) => { const c = Math.floor((t || Date.now()) / 30000), buf = Buffer.alloc(8); buf.writeUInt32BE(Math.floor(c / 2 ** 32), 0); buf.writeUInt32BE(c % 2 ** 32, 4);
  const h = require('crypto').createHmac('sha1', b32(secret)).update(buf).digest(), o = h[19] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0'); };
const mfaBlocked = u => curAal !== 'aal2' && (mfa.required || mfa.factors.some(f => f.user_id === u.id && f.status === 'verified'));
const role = u => { const s = u && staff.find(s => s.user_id === u.id && s.active); return s && !mfaBlocked(u) ? s.role : null; };
function canWrite0(u, kind, data){ const r = role(u); if(!r) return false; if(r === 'admin') return true; if(r === 'cashier') return !['labour','bundle','setting'].includes(kind);
  if(kind === 'doc') return ['JOB CARD','INSPECTION REPORT','DIAGNOSTIC REPORT'].includes((data||{}).type || ''); if(kind === 'timelog') return (data||{}).userId === u.id; return ['appt','photo','truck','tyreevent','toolmove','comeback','joblink','jobtrack','assetlog','diag','vehspec','jobupdate'].includes(kind); }
const canRead0 = (u, kind, data) => { const r = role(u); if(!r) return false; if(r !== 'technician') return true; if(['expense','po','payconfirm','income','transfer','jobpart','supplier','supbill','suppay','worker','staffpay','corp','msglog'].includes(kind)) return false; return kind !== 'doc' || ['JOB CARD','INSPECTION REPORT','DIAGNOSTIC REPORT'].includes((data||{}).type || ''); };

// v11.2 multi-branch stand-in (same rules as 25-team-db-branches-11.2.sql)
const BRS = ['setting','role','staffrole','branch','customer','vehspec','truck','corp','supplier','item','part','labour','bundle','worker','crmtask','crmnote','deal','lcust','consent','ppartner','reminder','service','counter'];
const addon = {row:null, garageId:'7716553410469945622', keys:new Set()};
const myBr = u => { const s = u && staff.find(x => x.user_id === u.id && x.active); return s && Array.isArray(s.branches) && s.branches.length ? s.branches : null; };
const brOk = (br, kind, data) => !br || BRS.includes(kind) || ((kind === 'bxfer' || kind === 'bcharge') && (br.includes((data||{}).from) || br.includes((data||{}).to))) || br.includes((data||{}).branch || 'main');
const brWriteOk = (br, kind, data) => !br || (!['setting','role','staffrole','branch','labour','bundle','corp'].includes(kind) && brOk(br, kind, data));
const addonActive = () => !!(addon.row && new Date(addon.row.expires + 'T00:00:00Z').getTime() + 30 * 864e5 >= Date.now() - 864e5);
const canRead = (u, kind, data) => canRead0(u, kind, data) && brOk(myBr(u), kind, data);
function canWrite(u, kind, data){ return canWrite0(u, kind, data) && brWriteOk(myBr(u), kind, data); }
const META = ['_rev','_baseRev','_base','_at','_by','_srv'];
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => !META.includes(k)).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v == null ? null : v);
const staffName = u => (staff.find(s => s.user_id === (u && u.id)) || {}).name;
const portal = {links:[], sessions:[], code:null}; const sha = t => require('crypto').createHash('sha256').update(String(t)).digest('hex');
function mockJobs(rk, nk){
      const since = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10), del30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
      const jobs = [...records.values()].filter(d => d.kind === 'doc' && !d.deleted && d.data.type === 'JOB CARD' && d.data.status !== 'Cancelled' && regKey(d.data.vehReg) === rk && (nameKey(d.data.custName).includes(nk) || (nameKey(d.data.custName).length >= 3 && nk.includes(nameKey(d.data.custName)))) && String(d.data.date || '') >= since)
        .map(d => { const t = records.get('jt_' + d.id); const td = t && !t.deleted ? t.data : {}; if(td.stage === 'Delivered' && String(td.deliveredAt || '') < del30) return null;
          const q = td.portalQuote && records.get(td.portalQuote); const ap = q && [...approvals.values()].filter(a => a.doc_id === q.id && a.status !== 'cancelled').pop();
          return {docNo:d.data.docNo, date:d.data.date, reg:d.data.vehReg, vehicle:d.data.vehMakeModel, company:d.data.companyName, complaint:d.data.jcComplaint, stage:td.stage || 'Received', promised:td.promised || d.data.jcEta || null, deliveredAt:td.deliveredAt || null,
            updates:[...records.values()].filter(x => x.kind === 'jobupdate' && !x.deleted && x.data.rootId === d.id).sort((a, b) => String(b.data.at).localeCompare(String(a.data.at))).map(x => ({at:x.data.at, text:x.data.text, media:x.data.media || []})),
            sheets:(() => { const fam = mockFamily(d.id); return [...records.values()].filter(w => w.kind === 'wsheet' && !w.deleted && fam.has(w.data.rootId)).map(w => ({type:w.data.type, date:w.data.date, note:(w.data.extra || {}).note, rows:(w.data.rows || []).filter(r => r.res).map(r => ({label:r.label, res:r.res, bad:!!r.bad}))})); })(),
            invoices:(() => { const fam = mockFamily(d.id); return [...records.values()].filter(i => i.kind === 'doc' && !i.deleted && String(i.data.type).toUpperCase() === 'INVOICE' && i.data.status !== 'Cancelled' && fam.has(i.id)).map(i => ({docNo:i.data.docNo, date:i.data.date, grand:+i.data.grand || 0, paid:(i.data.paymentEntries || []).reduce((s, x) => s + (+x.amount || 0), 0)})); })(),
            quote:q && !q.deleted ? {docNo:q.data.docNo, date:q.data.date, parts:q.data.parts, labour:q.data.labour, discount:q.data.discountAmt, vat:q.data.vat, grand:q.data.grand, notes:q.data.notes, approval:ap ? {token:ap.token, status:ap.status} : null} : null}; }).filter(Boolean);
      return jobs; }
function writeRec(u, r){ const old = records.get(r.id); const data = Object.assign({}, r.data || {});
  if(!old){ data._rev = 1; delete data._baseRev; const row = {id:r.id, kind:r.kind, data, deleted:!!r.deleted, rev:1, updated_at:ts(), updated_by:u.id}; records.set(r.id, row); return row; }
  if(canon(data) === canon(old.data) && !!r.deleted === !!old.deleted) return old;
  const base = data._baseRev != null ? Number(data._baseRev) : null;
  if(base != null && base !== old.rev){ conflicts.push({id:conflicts.length + 1, created_at:ts(), record_id:old.id, kind:old.kind, base_rev:base, server_rev:old.rev, server_data:old.data, server_deleted:old.deleted, incoming_data:data, incoming_deleted:!!r.deleted, by_user:u.id, by_name:staffName(u), status:'open'}); old.updated_at = ts(); return old; }
  delete data._baseRev; const rev = old.rev + 1; data._rev = rev; const row = {id:r.id, kind:r.kind, data, deleted:!!r.deleted, rev, updated_at:ts(), updated_by:u.id}; records.set(r.id, row); return row; }
let clock = Date.now();
const ts = () => new Date(++clock).toISOString().replace('Z', '123+00:00');
function send(res, code, body){ res.writeHead(code, {'Content-Type':'application/json', 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'*', 'Access-Control-Allow-Methods':'*'}); res.end(body === undefined ? '' : JSON.stringify(body)); }
const srv = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => { const raw = Buffer.concat(chunks); const b = /^(image|video)\//.test(req.headers['content-type'] || '') ? '' : raw.toString();
    if(req.method === 'OPTIONS') return send(res, 204);
    const url = new URL(req.url, 'http://x'); let body = null; try{ body = b ? JSON.parse(b) : null; }catch(e){ body = null; } const p = url.pathname;
    if(process.env.OFFLINE === '1' || global.offline) { req.socket.destroy(); return; }
    if(p === '/auth/v1/settings') return send(res, 200, {});
    curAal = /Bearer tok2_/.test(req.headers.authorization || '') ? 'aal2' : 'aal1';
    { const um = userByTok(req.headers.authorization), fm = /^\/auth\/v1\/factors(?:\/([^/]+))?(?:\/(challenge|verify))?$/.exec(p);
      const sess = (u, aal) => ({access_token:(aal === 'aal2' ? 'tok2_' : 'tok_') + u.id, refresh_token:(aal === 'aal2' ? 'r2_' : 'r_') + u.id, expires_in:3600, user:{id:u.id, email:u.email}});
      if(p === '/auth/v1/user' && req.method === 'GET'){ if(!um) return send(res, 401, {msg:'Invalid token'}); return send(res, 200, {id:um.id, email:um.email, factors:mfa.factors.filter(f => f.user_id === um.id).map(f => ({id:f.id, factor_type:'totp', friendly_name:f.name, status:f.status}))}); }
      if(fm){ if(!um) return send(res, 401, {msg:'Invalid token'});
        if(!fm[1] && req.method === 'POST'){ const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', secret = [...require('crypto').randomBytes(20)].map(x => A[x % 32]).join(''), f = {id:'fac-' + (++seq), user_id:um.id, secret, status:'unverified', name:(body || {}).friendly_name || 'App'};
          mfa.factors.push(f); const uri = 'otpauth://totp/Robotik:' + encodeURIComponent(um.email) + '?secret=' + secret + '&issuer=Robotik';
          return send(res, 200, {id:f.id, type:'totp', friendly_name:f.name, totp:{qr_code:'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', secret, uri}}); }
        const f = mfa.factors.find(x => x.id === fm[1] && x.user_id === um.id); if(!f) return send(res, 404, {msg:'Factor not found'});
        if(req.method === 'DELETE'){ if(f.status === 'verified' && curAal !== 'aal2') return send(res, 403, {msg:'AAL2 required to unenroll verified factor'}); mfa.factors.splice(mfa.factors.indexOf(f), 1); return send(res, 200, {id:f.id}); }
        if(fm[2] === 'challenge'){ const c = 'ch-' + (++seq); mfa.challenges.set(c, f.id); return send(res, 200, {id:c, expires_at:Math.floor(Date.now() / 1000) + 300}); }
        if(fm[2] === 'verify'){ if(mfa.challenges.get((body || {}).challenge_id) !== f.id) return send(res, 422, {msg:'Challenge not found'});
          const ok = [-1, 0, 1].some(d => totp(f.secret, Date.now() + d * 30000) === String((body || {}).code || '')); mfa.challenges.delete(body.challenge_id);
          if(!ok) return send(res, 422, {msg:'Invalid TOTP code entered'}); f.status = 'verified'; return send(res, 200, sess(um, 'aal2')); } }
      if(/^\/rest\/v1\/rpc\/(fc|rf)_mfa_status$/.test(p)){ if(mfa.absent) return send(res, 404, {code:'PGRST202', message:'Could not find the function'}); if(!um) return send(res, 401, {message:'JWT invalid'}); const s0 = staff.find(x => x.user_id === um.id && x.active);
        return send(res, 200, {required:mfa.required, enrolled:mfa.factors.some(f => f.user_id === um.id && f.status === 'verified'), aal:curAal, access:!!(s0 && !mfaBlocked(um))}); }
      if(/^\/rest\/v1\/rpc\/(fc|rf)_mfa_require$/.test(p)){ if(!um || role(um) !== 'admin') return send(res, 400, {message:'Only an admin can change two-step sign-in.', code:'P0001'});
        if(body.p_on && curAal !== 'aal2') return send(res, 400, {message:'Switch on two-step sign-in for your own account first and sign in with a code, so that you are not locked out.', code:'P0001'});
        mfa.required = !!body.p_on; return send(res, 200, mfa.required); }
      if(p === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token' && /^r2_/.test((body || {}).refresh_token || '')){ const u2 = users.find(x => 'r2_' + x.id === body.refresh_token); if(u2) return send(res, 200, sess(u2, 'aal2')); }
    }
    if(process.env.FC === '1'){   // Robotik Fleet Cloud stand-in (one fleet; separation between fleets is tested on real Postgres)
      if(p === '/rest/v1/rpc/fc_code_status'){ const c = fc.codes.get(String(body.p_code || '').toUpperCase()); return send(res, 200, !c ? 'unknown' : !c.active ? 'off' : c.claimed ? 'used' : 'available'); }
      if(p === '/rest/v1/rpc/fc_register_code'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); const k = String(body.p_code).toUpperCase(), c = fc.codes.get(k) || {claimed:false};
        fc.codes.set(k, Object.assign(c, {name:body.p_name || c.name, active:body.p_active !== false})); return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_overview'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'});
        return send(res, 200, [...fc.codes.entries()].map(([code, c]) => ({code, name:c.name, active:c.active, registered:c.claimed, users:staff.filter(s => s.active).length, vehicles:[...records.values()].filter(r => r.kind === "truck" && !r.deleted).length, last:null}))); }
      if(p === '/auth/v1/signup'){ if(users.find(u => u.email === body.email)) return send(res, 400, {msg:'User already registered'});
        const d = body.data || {}, u = {id:'00000000-0000-0000-0000-' + String(++seq).padStart(12, '0'), email:body.email, pw:body.password, name:d.name}; users.push(u);
        let r = 'technician', act = false; const c = d.fleet_code && fc.codes.get(String(d.fleet_code).toUpperCase());
        if(c && c.active && !c.claimed){ c.claimed = true; fc.fleetName = d.fleet_name; r = 'admin'; act = true; }
        else if(d.invite && fc.invites.has(d.invite)){ r = fc.invites.get(d.invite); fc.invites.delete(d.invite); act = true; }
        staff.push({user_id:u.id, email:u.email, name:u.name || u.email.split('@')[0], role:r, active:act, created_at:ts()});
        return send(res, 200, {access_token:tok(u), refresh_token:'r_' + u.id, expires_in:3600, user:{id:u.id, email:u.email}}); }
      const u0 = userByTok(req.headers.authorization);
      if(p === '/rest/v1/rpc/fc_me'){ const s0 = u0 && staff.find(s => s.user_id === u0.id && s.active); return send(res, 200, s0 ? {fleet:'f-1', name:fc.fleetName, code:'', role:s0.role} : null); }
      if(p === '/rest/v1/rpc/fc_erase_records'){ if(role(u0) !== 'admin') return send(res, 400, {message:'Only an admin can erase records.'}); let n = 0; (body.p_ids || []).forEach(id => { const o = records.get(id); if(o){ n++; const rev = o.rev + 1; records.set(id, {id, kind:o.kind, data:{erased:true, _rev:rev}, deleted:true, rev, updated_at:ts(), updated_by:u0.id}); } }); fc.erased = (fc.erased || 0) + n; return send(res, 200, {ok:true, erased:n}); }
      if(p === '/rest/v1/rpc/fc_erase_history'){ if(role(u0) !== 'admin') return send(res, 400, {message:'Only an admin can do this.'}); fc.histErased = (fc.histErased || []).concat(body.p_ids || []); return send(res, 200, {ok:true, removed:0}); }
      if(p === '/rest/v1/rpc/fc_close_account'){ if(role(u0) !== 'admin') return send(res, 400, {message:'Only an admin of an active account can close it.'}); if(String(body.p_confirm || '').trim().toLowerCase() !== String(fc.fleetName || '').trim().toLowerCase()) return send(res, 400, {message:'Type the company name exactly as shown to confirm.'});
        const n = records.size, m = staff.length; records.clear(); staff.splice(0); users.splice(0); fc.closed = true; return send(res, 200, {ok:true, records:n, users:m}); }
      if(p.startsWith('/storage/v1/object/sign/rf-media/') && req.method === 'POST'){ if(!role(u0)) return send(res, 400, {message:'not allowed'}); const k = p.slice('/storage/v1/object/sign/rf-media/'.length); fc.signed = (fc.signed || 0) + 1; return send(res, 200, {signedURL:'/object/sign/rf-media/' + k + '?token=t' + seq}); }
      if(p.startsWith('/storage/v1/object/sign/rf-media/') && req.method === 'GET'){ const m = media.get(p.slice('/storage/v1/object/sign/rf-media/'.length)); if(!m){ res.writeHead(404); return res.end(); } res.writeHead(200, {'Content-Type':m.type, 'Access-Control-Allow-Origin':'*'}); return res.end(m.data); }
      if(p.startsWith('/storage/v1/object/public/rf-media/') && fc.private){ res.writeHead(400); return res.end('{"error":"Bucket not public"}'); }
      if(p === '/storage/v1/object/list/rf-media'){ const pre = body.prefix || '', seen = new Set(), out = []; [...media.keys()].filter(k => k.startsWith(pre)).forEach(k => { const rest = k.slice(pre.length), i = rest.indexOf('/'); if(i < 0) out.push({name:rest, id:'x' + k}); else if(!seen.has(rest.slice(0, i))){ seen.add(rest.slice(0, i)); out.push({name:rest.slice(0, i), id:null}); } }); return send(res, 200, out); }
      if(p === '/__fc'){ return send(res, 200, {erased:fc.erased || 0, histErased:fc.histErased || [], closed:!!fc.closed, signed:fc.signed || 0, media:[...media.keys()], records:records.size, users:users.length}); }
      if(p === '/__fcprivate'){ fc.private = true; return send(res, 200, {ok:true}); }
      // ---- 9.2 stand-ins (behaviour is tested on real Postgres; these check the app screens) ----
      fc.keys = fc.keys || []; fc.hooks = fc.hooks || []; fc.pins = fc.pins || {}; fc.fails = fc.fails || {}; fc.tests = fc.tests || []; fc.sbx = fc.sbx || [];
      const adminOnly = () => role(u0) !== 'admin' && send(res, 400, {message:'Only an admin can do this.'});
      if(p === '/rest/v1/rpc/fc_api_keys_list'){ if(adminOnly()) return; return send(res, 200, fc.keys); }
      if(p === '/rest/v1/rpc/fc_api_key_new'){ if(adminOnly()) return; const sc = (body.p_scopes || []).filter(x => /^(fuel:(write|read|reverse|status)|vehicles:reference|reports:read|records:(read|write))$/.test(x));
        if(!sc.length) return send(res, 400, {message:'Choose at least one permission.'}); if(sc.some(x => x.startsWith('fuel:')) && !body.p_provider) return send(res, 400, {message:'Fuel permissions need the fuel card company\'s name: the key is tied to that company.'});
        const k = {id:fc.keys.length + 1, name:body.p_name, prefix:'rfk_live_abcd', scopes:sc, provider:body.p_provider || null, rate:body.p_rate || 60, expires_at:body.p_days ? new Date(Date.now() + body.p_days * 864e5).toISOString() : null, created_at:ts(), uses:0, revoked:false, errors_24h:0};
        fc.keys.push(k); return send(res, 200, {key:'rfk_live_' + 'ab'.repeat(24), scopes:sc, provider:k.provider}); }
      if(p === '/rest/v1/rpc/fc_api_key_revoke'){ const k = fc.keys.find(x => x.id === body.p_id); if(k) k.revoked = true; return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_webhooks_list'){ if(adminOnly()) return; return send(res, 200, fc.hooks.map(h => ({id:h.id, url:h.url, kinds:['*'], active:h.active, fails:h.fails, delivered_24h:3, waiting:1, failed_7d:h.dead.length, last:{at:ts(), status:'retry', error:'500 Internal error', code:500}}))); }
      if(p === '/rest/v1/rpc/fc_webhook_set'){ if(adminOnly()) return; const h = {id:fc.hooks.length + 1, url:body.p_url, active:true, fails:0, dead:[{id:900 + fc.hooks.length, event:'ffuel', at:ts(), status:'failed', attempts:8, code:500, error:'500 Internal error'}]}; fc.hooks.push(h); return send(res, 200, {ok:true, secret:'whsec_test'}); }
      if(p === '/rest/v1/rpc/fc_webhook_deliveries'){ if(adminOnly()) return; const h = fc.hooks.find(x => x.id === body.p_hook); return send(res, 200, h ? h.dead : []); }
      if(p === '/rest/v1/rpc/fc_webhook_redeliver'){ if(adminOnly()) return; fc.hooks.forEach(h => h.dead.forEach(m => { if(m.id === body.p_msg){ m.status = 'queued'; m.attempts = 0; } })); return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_webhook_test'){ if(adminOnly()) return; fc.pinged = (fc.pinged || 0) + 1; return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_pin_set'){ if(!['admin','cashier'].includes(role(u0))) return send(res, 400, {message:'Only a fleet manager can set driver PINs.'}); if(!/^\d{4,6}$/.test(body.p_pin || '')) return send(res, 400, {message:'A PIN is 4 to 6 digits.'}); fc.pins[body.p_driver] = body.p_pin; return send(res, 200, {ok:true, pin:true}); }
      if(p === '/rest/v1/rpc/fc_pin_check'){ if(!role(u0)) return send(res, 400, {message:'Not signed in'}); const f = fc.fails[body.p_driver] = fc.fails[body.p_driver] || {n:0, until:0};
        if(f.until > Date.now()) return send(res, 200, {ok:false, locked_until:new Date(f.until).toISOString()}); if(!(body.p_driver in fc.pins)) return send(res, 200, {ok:true, pin:false});
        if(fc.pins[body.p_driver] === body.p_pin){ f.n = 0; return send(res, 200, {ok:true, pin:true}); } f.n++; if(f.n >= 5){ f.n = 0; f.until = Date.now() + 15 * 60000; return send(res, 200, {ok:false, pin:true, left:0, locked_until:new Date(f.until).toISOString()}); } return send(res, 200, {ok:false, pin:true, left:5 - f.n}); }
      if(p === '/rest/v1/rpc/fc_pins_status'){ return send(res, 200, {pins:Object.keys(fc.pins), locked:Object.entries(fc.fails).filter(([k, f]) => f.until > Date.now()).map(([k, f]) => ({driver:k, until:new Date(f.until).toISOString()}))}); }
      if(p === '/rest/v1/rpc/fc_pin_unlock'){ delete fc.fails[body.p_driver]; return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_restore_tests_list'){ if(adminOnly()) return; return send(res, 200, fc.tests); }
      if(p === '/rest/v1/rpc/fc_restore_test_now'){ if(adminOnly()) return; const t = {at:ts(), ok:true, records:records.size, media:media.size, media_missing:0, detail:'snapshot opened and checked'}; fc.tests.unshift(t); return send(res, 200, t); }
      if(p === '/rest/v1/rpc/fc_snapshots_list'){ if(adminOnly()) return; return send(res, 200, [{id:1, taken_at:ts(), records:records.size, media:media.size}]); }
      if(p === '/rest/v1/rpc/fc_sandbox_list'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); return send(res, 200, fc.sbx); }
      if(p === '/rest/v1/rpc/fc_sandbox_new'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); const x = {fleet_code:'SBX-' + (1000 + fc.sbx.length), name:'Sandbox — ' + body.p_partner, active:true, created_at:ts(), transactions:0, accepted:0, rejected:0, expires_at:new Date(Date.now() + 90 * 864e5).toISOString()};
        fc.sbx.unshift(x); return send(res, 200, {fleet_code:x.fleet_code, key:'rfk_test_' + 'cd'.repeat(24), provider:body.p_partner, expires_at:x.expires_at, vehicles:[{vehicle_id:'sbx_v1', registration:'SBX 001 AA', card_masked:'700000******0001'}]}); }
      if(p === '/rest/v1/rpc/fc_sandbox_close'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); fc.sbx.forEach(x => { if(x.fleet_code === body.p_code) x.active = false; }); return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_snapshots_export'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); return send(res, 200, {format:'rf-offsite-1', exported_at:ts(), snapshots:[{fleet_code:'RF-TEST', payload:'AAAA'}]}); }
      if(p === '/rest/v1/rpc/fc_backup_key_export'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); return send(res, 200, {backup_key:'deadbeef', note:'Keep this key OFF-SITE.'}); }
      // ERPNext engine (fleet-cloud-9.4): the mock answers as if the Fleet Cloud had already heard back from ERPNext
      if(p.startsWith('/rest/v1/rpc/fc_erp_')){ const fn = p.slice(13), E = fc.erp, r0 = role(u0);
        const view = () => Object.assign({connected:true, url:E.url, key_hint:E.key.slice(0, 4) + '…', managed:!!E.managed, status:E.status, user:'fleet-api@acme.ng', company:E.company, abbr:'ALL', currency:'NGN', cost_center:'Main - ALL', payable:'Creditors - ALL', supplier_group:E.sg || 'Local', map:E.map, auto:E.auto, start_date:E.start, meta:E.meta,
          counts:{posted:Object.keys(fc.erpDocs).length}, failed:[], posted:Object.entries(fc.erpDocs).slice(-20).map(([src, d]) => ({src, date:d.date, erp_name:d.name, desc:d.desc, hash:d.hash})), srcs:Object.fromEntries(Object.entries(fc.erpDocs).map(([k, d]) => [k, ['posted', d.hash, d.name]]))});
        if(fn === 'fc_erp_hq'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); return send(res, 200, E ? [Object.assign({code:'ACME', name:'Lagos Haulage Ltd'}, view())] : []); }
        if(fn === 'fc_erp_hq_connect'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); fc.erpHq = body; return send(res, 200, {ok:true}); }
        if(!['admin', 'cashier'].includes(r0)) return send(res, 400, {message:'Only an admin or cashier can post to ERPNext.'});
        const adm = ['fc_erp_connect', 'fc_erp_settings', 'fc_erp_create_accounts', 'fc_erp_disconnect', 'fc_erp_refresh'].includes(fn); if(adm && r0 !== 'admin') return send(res, 400, {message:'Only an admin can set up ERPNext.'});
        if(fn === 'fc_erp_status') return send(res, 200, E ? view() : {connected:false});
        if(fn === 'fc_erp_connect'){ if(!/^https:\/\//.test(body.p_url || '')) return send(res, 400, {message:'Enter the ERPNext address starting with https://'}); fc.erpSecret = body.p_secret;
          fc.erp = {url:body.p_url.replace(/\/$/, ''), key:body.p_key, status:'ok', company:'Acme Logistics Ltd', map:{}, auto:true, start:'2026-01-01', meta:{companies:[{name:'Acme Logistics Ltd'}], supplier_groups:[{name:'Local'}, {name:'Services'}], cost_centers:[{name:'Main - ALL'}, {name:'Logistics - ALL'}],
            accounts:[['Indirect Expenses', 'Expense', 1], ['Creditors', 'Liability'], ['Cash', 'Asset'], ['VAT Input', 'Asset'], ['Miscellaneous Expenses', 'Expense']].map(([n, rt, g]) => ({name:n + ' - ALL', account_name:n, root_type:rt, is_group:g || 0}))}}; fc.erpDocs = {}; fc.erpCalls = []; return send(res, 200, {ok:true, status:'checking'}); }
        if(!E) return send(res, 400, {message:'Connect ERPNext first.'});
        if(fn === 'fc_erp_settings'){ const q = body.p; if(q.map) E.map = q.map; if(q.auto != null) E.auto = q.auto; if(q.start_date) E.start = q.start_date; if(q.supplier_group) E.sg = q.supplier_group; return send(res, 200, {ok:true}); }
        if(fn === 'fc_erp_create_accounts'){ (body.p_names || []).forEach(n => E.meta.accounts.push({name:n + ' - ALL', account_name:n, root_type:'Expense', is_group:0})); return send(res, 200, {ok:true, creating:(body.p_names || []).length, under:'Indirect Expenses - ALL'}); }
        if(fn === 'fc_erp_post'){ const t = {ok:true, queued:0, unchanged:0, reposting:0, cancelling:0}; fc.erpCalls.push(body.p_entries);
          (body.p_entries || []).forEach(x => { if(x.date < E.start) return; const d = fc.erpDocs[x.src]; if(d && d.hash === x.hash) t.unchanged++; else { if(d) t.reposting++; else t.queued++; fc.erpDocs[x.src] = Object.assign({}, x, {name:'ACC-JV-2026-' + String(Object.keys(fc.erpDocs).length + 1).padStart(5, '0')}); } }); return send(res, 200, t); }
        if(fn === 'fc_erp_disconnect'){ fc.erp = null; return send(res, 200, {ok:true}); }
        return send(res, 200, {ok:true}); }
      fc.errs = fc.errs || [];
      if(p === '/rest/v1/rpc/fc_error_log'){ (body.p_items || []).forEach(x => { const e = fc.errs.find(y => y.message === x.message); if(e) e.count++; else fc.errs.push(Object.assign({sig:'s' + fc.errs.length, count:1, fleets:1, last_at:ts(), fixed:false}, x)); }); return send(res, 200, (body.p_items || []).length); }
      if(p === '/rest/v1/rpc/fc_errors_list'){ if(body.p_key !== fc.reg) return send(res, 400, {message:'Wrong registration key.'}); return send(res, 200, fc.errs); }
      if(p === '/rest/v1/rpc/fc_error_fixed'){ fc.errs.forEach(e => { if(e.sig === body.p_sig) e.fixed = true; }); return send(res, 200, {ok:true}); }
      if(p === '/rest/v1/rpc/fc_recovery_drill_now'){ if(adminOnly()) return; const t = {at:ts(), ok:true, records:records.size, media:0, media_missing:0, detail:'Full drill: ' + records.size + ' records restored into a scratch table; all match'}; fc.tests.unshift(t); return send(res, 200, Object.assign({kinds:{truck:1}}, t)); }
      if(p === '/__fc92'){ return send(res, 200, {erp:fc.erp, erpSecret:fc.erpSecret, erpDocs:fc.erpDocs, erpCalls:fc.erpCalls, erpHq:fc.erpHq, errs:fc.errs, pins:fc.pins, pinged:fc.pinged || 0, keys:fc.keys, hooks:fc.hooks}); }
      if(p === '/rest/v1/rpc/fc_new_invite'){ if(role(u0) !== 'admin') return send(res, 400, {message:'Only a fleet admin can add staff.'}); const t = 'inv' + (++seq); fc.invites.set(t, body.p_role || 'technician'); return send(res, 200, t); }
    }
    if(p === '/auth/v1/signup'){ if(users.find(u => u.email === body.email)) return send(res, 400, {msg:'User already registered'});
      const u = {id:'00000000-0000-0000-0000-' + String(++seq).padStart(12, '0'), email:body.email, pw:body.password, name:(body.data||{}).name};
      users.push(u); const first = staff.length === 0; staff.push({user_id:u.id, email:u.email, name:u.name || u.email.split('@')[0], role:first ? 'admin' : 'technician', active:first, created_at:ts()});
      return send(res, 200, {access_token:tok(u), refresh_token:'r_' + u.id, expires_in:3600, user:{id:u.id, email:u.email}}); }
    if(p === '/auth/v1/token'){ const gt = url.searchParams.get('grant_type');
      if(gt === 'password' && /^busy@/.test((body || {}).email || '')) return send(res, 429, {code:'over_request_rate_limit', msg:'Request rate limit reached'});   // Supabase per-address limit
      const u = gt === 'password' ? users.find(u => u.email === body.email && u.pw === body.password) : users.find(u => 'r_' + u.id === body.refresh_token);
      if(!u) return send(res, 400, {error_description:'Invalid login credentials'});
      return send(res, 200, {access_token:tok(u), refresh_token:'r_' + u.id, expires_in:3600, user:{id:u.id, email:u.email}}); }
    const u = userByTok(req.headers.authorization);
    // ERPNext engine of a team database (garage-db-erpnext.sql): one book per company; answers as if ERPNext had replied
    if(p.startsWith('/rest/v1/rpc/fc_erp_')){ const fn = p.slice(13), b = Number(body.p_book || 0), r0 = role(u); global.WSERP = global.WSERP || {books:{}, posts:[]}; const W = global.WSERP, E = W.books[b];
      if(!['admin', 'cashier'].includes(r0)) return send(res, 400, {message:'Only an admin or cashier can post to ERPNext.'});
      if(['fc_erp_connect', 'fc_erp_settings', 'fc_erp_create_accounts', 'fc_erp_disconnect', 'fc_erp_refresh'].includes(fn) && r0 !== 'admin') return send(res, 400, {message:'Only an admin can set up ERPNext.'});
      const acc = (n, rt, at, g) => ({name:n + ' - RFX', account_name:n, root_type:rt, account_type:at || '', is_group:g || 0});
      if(fn === 'fc_erp_status'){ if(!E) return send(res, 200, {connected:false, book:b});
        return send(res, 200, {connected:true, book:b, url:E.url, status:'ok', user:'api@rfx', company:E.company, currency:'NGN', cost_center:'Main - RFX', receivable:'Debtors - RFX', customer_group:E.cg || 'Individual', map:E.map, auto:E.auto, start_date:E.start, meta:E.meta,
          counts:{posted:Object.keys(E.docs).length}, failed:[], posted:Object.entries(E.docs).map(([src, d]) => ({src, date:d.date, erp_name:d.name, desc:d.desc})), srcs:Object.fromEntries(Object.entries(E.docs).map(([k, d]) => [k, ['posted', d.hash, d.name]]))}); }
      if(fn === 'fc_erp_connect'){ if(!/^https:\/\//.test(body.p_url || '')) return send(res, 400, {message:'Enter the ERPNext address starting with https://'}); W.secret = body.p_secret;
        W.books[b] = {url:body.p_url.replace(/\/$/, ''), company:'Robotik Fix Ltd', map:{}, auto:true, start:'2026-01-01', docs:{}, meta:{companies:[{name:'Robotik Fix Ltd'}], customer_groups:[{name:'Commercial'}, {name:'Individual'}],
          accounts:[acc('Direct Income', 'Income', '', 1), acc('Indirect Expenses', 'Expense', '', 1), acc('Cash', 'Asset', 'Cash'), acc('Access Bank', 'Asset', 'Bank'), acc('Debtors', 'Asset', 'Receivable'), acc('Sales', 'Income'), acc('Service', 'Income'), acc('VAT', 'Liability', 'Tax'),
            acc('Rent', 'Expense'), acc('Salaries & wages', 'Expense'), acc('Miscellaneous Expenses', 'Expense'), acc('Accumulated Depreciation', 'Asset', 'Accumulated Depreciation'), acc('Depreciation', 'Expense', 'Depreciation')]}}; return send(res, 200, {ok:true}); }
      if(!E) return send(res, 400, {message:'Connect ERPNext first.'});
      if(fn === 'fc_erp_settings'){ const q = body.p; if(q.map) E.map = q.map; if(q.auto != null) E.auto = q.auto; if(q.start_date) E.start = q.start_date; if(q.customer_group) E.cg = q.customer_group; return send(res, 200, {ok:true}); }
      if(fn === 'fc_erp_create_accounts'){ (body.p_names || []).forEach(x => E.meta.accounts.push(acc(x.name, x.root))); W.created = body.p_names; return send(res, 200, {ok:true, creating:body.p_names.length, under:'Direct Income - RFX, Indirect Expenses - RFX'}); }
      // v10.3 records both ways
      if(fn === 'fc_erp_masters_pull'){ if(r0 !== 'admin') return send(res, 400, {message:'Only an admin can set up ERPNext.'}); W.pulled = (W.pulled || 0) + 1; E.lists = {customer:{at:new Date().toISOString(), rows:[{name:'Dangote Logistics Ltd', customer_name:'Dangote Logistics Ltd'}, {name:'Julius Berger', customer_name:'Julius Berger', mobile_no:'0809'}]},
          supplier:{at:new Date().toISOString(), rows:[]}, item:{at:new Date().toISOString(), rows:[{item_code:'Oil filter', item_name:'Oil filter', item_group:'Products', standard_rate:4500, is_stock_item:1}, {item_code:'Engine diagnosis', item_name:'Engine diagnosis', item_group:'Services', standard_rate:10000, is_stock_item:0}]}};
        E.meta.item_groups = [{name:'Products'}, {name:'Services'}, {name:'Tyres'}]; E.meta.warehouses = [{name:'Stores - RFX'}, {name:'Ikeja - RFX'}];
        E.lists.bin = {at:new Date().toISOString(), rows:(W.bins || [])}; E.lists.warehouse = {at:new Date().toISOString(), rows:E.meta.warehouses}; return send(res, 200, {ok:true}); }
      if(fn === 'fc_erp_masters') return send(res, 200, {lists:E.lists || {}, push:E.push || null, item_groups:E.meta.item_groups || null, warehouses:E.meta.warehouses || null});
      if(fn === 'fc_erp_masters_push'){ if(r0 !== 'admin') return send(res, 400, {message:'Only an admin can set up ERPNext.'}); W.pushed = body.p_list; E.push = {at:new Date().toISOString(), sent:body.p_list.length, created:body.p_list.length, existing:0, failed:0, errors:[]}; return send(res, 200, {ok:true, sent:body.p_list.length}); }
      if(fn === 'fc_erp_post'){ const t = {ok:true, queued:0, unchanged:0, reposting:0, cancelling:0}; W.posts.push({book:b, entries:body.p_entries});
        (body.p_entries || []).forEach(x => { if(x.date < E.start) return; const d = E.docs[x.src]; if(d && d.hash === x.hash) t.unchanged++; else { d ? t.reposting++ : t.queued++; E.docs[x.src] = Object.assign({}, x, {name:'ACC-JV-' + String(Object.keys(E.docs).length + 1).padStart(5, '0')}); } }); return send(res, 200, t); }
      return send(res, 200, {ok:true}); }
    if(p === '/__wserp') return send(res, 200, global.WSERP || {});
    if(p === '/__wsbins'){ global.WSERP = global.WSERP || {books:{}, posts:[]}; global.WSERP.bins = body.bins || []; return send(res, 200, {ok:true}); }
    // 11.9: private photos. lock.on = the store after security-update-2: open addresses refused, only signed ones open
    if(p.startsWith('/storage/v1/object/sign/rf-media/') && req.method === 'POST'){ lock.asked++; const k = decodeURIComponent(p.slice('/storage/v1/object/sign/rf-media/'.length)); if(lock.noSign || !role(u) || !media.has(k)) return send(res, 400, {message:'Object not found'}); return send(res, 200, {signedURL:'/object/sign/rf-media/' + k + '?token=' + lock.token(k)}); }
    if(p.startsWith('/storage/v1/object/sign/rf-media/') && req.method === 'GET'){ const k = decodeURIComponent(p.slice('/storage/v1/object/sign/rf-media/'.length)), m = media.get(k); if(!m || url.searchParams.get('token') !== lock.token(k)){ res.writeHead(400); return res.end(); } res.writeHead(200, {'Content-Type':m.type, 'Access-Control-Allow-Origin':'*'}); return res.end(m.data); }
    if(p.startsWith('/storage/v1/object/public/rf-media/') && lock.on){ lock.refused++; res.writeHead(400, {'Access-Control-Allow-Origin':'*'}); return res.end('{"error":"Bucket not found"}'); }
    if(p.startsWith('/storage/v1/object/public/rf-media/')){ const m = media.get(p.slice('/storage/v1/object/public/rf-media/'.length)); if(!m){ res.writeHead(404); return res.end(); } res.writeHead(200, {'Content-Type':m.type, 'Access-Control-Allow-Origin':'*'}); return res.end(m.data); }
    if(p === '/storage/v1/object/rf-media' && req.method === 'DELETE'){ if(!['admin','cashier'].includes(role(u))) return send(res, 200, []); (body.prefixes || []).forEach(k => media.delete(k)); return send(res, 200, []); }
    if(p.startsWith('/storage/v1/object/rf-media/') && req.method === 'POST'){ if(!role(u)) return send(res, 403, {message:'new row violates row-level security policy'}); if(raw.length > 52428800) return send(res, 413, {message:'Payload too large'});
      media.set(p.slice('/storage/v1/object/rf-media/'.length), {type:req.headers['content-type'], data:raw}); return send(res, 200, {Key:'rf-media/' + p}); }
    if(p === '/rest/v1/rpc/rf_customer_book'){ const rk = regKey(body.p_reg), nk = nameKey(body.p_name);   // 11.0 portal booking request
      const j = [...records.values()].find(d => d.kind === 'doc' && d.data.type === 'JOB CARD' && regKey(d.data.vehReg) === rk && nameKey(d.data.custName).includes(nk));
      if(!j) return send(res, 200, {error:'We could not find your earlier visit with that plate number and name. Please call us to book.'});
      const id = 'ap_web_' + Math.random().toString(36).slice(2); records.set(id, {id, kind:'appt', deleted:false, rev:1, updated_at:ts(), data:{date:body.p_date, time:body.p_time, duration:60, custName:j.data.custName, vehReg:j.data.vehReg, service:body.p_note || '', status:'Requested', source:'portal'}});
      return send(res, 200, {ok:true, date:body.p_date, time:body.p_time}); }
    if(p === '/rest/v1/rpc/rf_customer_track' || p === '/rest/v1/rpc/rf_customer_book') return send(res, 200, {error:'For your privacy, tracking now uses the private link the workshop sends you by WhatsApp or SMS, or a code sent to your email. Please open that link, or ask the workshop for one.', moved:true});
    if(p === '/rest/v1/rpc/rf_portal_link_create'){ if(!role(u)) return send(res, 401, {message:'Sign in first.'}); const d = records.get(body.p_root);
      if(!d || d.data.type !== 'JOB CARD') return send(res, 400, {message:'Tracking links are made from a job card.'}); if(!canRead(u, d.kind, d.data)) return send(res, 400, {message:'You cannot share this job.'});
      const tok = require('crypto').randomBytes(24).toString('base64url'), days = Math.min(Math.max(+body.p_days || 30, 1), 180), id = require('crypto').randomUUID();
      portal.links.push({id, hash:sha(tok), root_id:d.id, rk:regKey(d.data.vehReg), nk:nameKey(d.data.custName), via:'link', created_name:staffName(u), created_at:new Date().toISOString(), expires_at:new Date(Date.now() + days * 864e5).toISOString(), revoked_at:null, last_used_at:null, uses:0});
      return send(res, 200, {id, token:tok, expires_at:new Date(Date.now() + days * 864e5).toISOString()}); }
    if(p === '/rest/v1/rf_portal_links'){ if(!role(u)) return send(res, 200, []); const r0 = (url.searchParams.get('root_id') || '').replace('eq.', '');
      return send(res, 200, portal.links.filter(l => l.root_id === r0 && records.get(l.root_id) && canRead(u, 'doc', records.get(l.root_id).data)).map(l => ({id:l.id, via:l.via, email:l.email, created_name:l.created_name, created_at:l.created_at, expires_at:l.expires_at, revoked_at:l.revoked_at, last_used_at:l.last_used_at, uses:l.uses})).reverse()); }
    if(p === '/rest/v1/rpc/rf_portal_link_revoke'){ if(!role(u)) return send(res, 401, {message:'Sign in first.'}); const l = portal.links.find(x => x.id === body.p_id); if(!l) return send(res, 400, {message:'Link not found.'});
      l.revoked_at = new Date().toISOString(); portal.sessions.filter(x => x.link === l.id).forEach(x => { x.revoked = true; }); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rpc/rf_portal_open'){ const l = portal.links.find(x => x.hash === sha(body.p_link || '') && x.via === 'link');
      if(!l) return send(res, 200, {error:'This tracking link is not valid. Ask the workshop for a new one.'}); if(l.revoked_at) return send(res, 200, {error:'This tracking link was cancelled. Ask the workshop for a new one.'});
      if(new Date(l.expires_at) < new Date()) return send(res, 200, {error:'This tracking link has expired. Ask the workshop for a new one.'});
      const tok = require('crypto').randomBytes(24).toString('base64url'); portal.sessions.push({hash:sha(tok), link:l.id, exp:Date.now() + 12 * 3600e3}); l.uses++; l.last_used_at = new Date().toISOString();
      return send(res, 200, {session:tok, expires_at:new Date(Date.now() + 12 * 3600e3).toISOString()}); }
    if(['/rest/v1/rpc/rf_portal_view', '/rest/v1/rpc/rf_portal_book', '/rest/v1/rpc/rf_portal_logout'].includes(p)){
      const se = portal.sessions.find(x => x.hash === sha(body.p_session || '')), l = se && portal.links.find(x => x.id === se.link);
      if(p.endsWith('logout')){ if(se) se.revoked = true; return send(res, 200, {ok:true}); }
      if(!se || se.revoked || se.exp < Date.now() || !l || l.revoked_at) return send(res, 200, {error:'Your tracking session has ended. Open the link from the workshop again.', expired:true});
      if(p.endsWith('view')) return send(res, 200, signJson({jobs:mockJobs(l.rk, l.nk), vehicle:l.rk}));
      const j = records.get(l.root_id); portal.books = (portal.books || 0) + 1; if(portal.books > 3) return send(res, 200, {error:'You have already sent 3 booking requests today. We will call you to confirm.'});
      const id = 'ap_web_' + Math.random().toString(36).slice(2); records.set(id, {id, kind:'appt', deleted:false, rev:1, updated_at:ts(), data:{date:body.p_date, time:body.p_time, duration:60, custName:j.data.custName, vehReg:j.data.vehReg, service:body.p_note || '', status:'Requested', source:'portal'}});
      return send(res, 200, {ok:true, date:body.p_date, time:body.p_time}); }
    if(p === '/functions/v1/portal-email'){ const rk = regKey(body.reg), em = String(body.email || '').toLowerCase().trim();
      const d = [...records.values()].find(x => x.kind === 'doc' && x.data.type === 'JOB CARD' && regKey(x.data.vehReg) === rk && [...records.values()].some(c => c.kind === 'customer' && String(c.data.email || '').toLowerCase() === em && nameKey(c.data.name) === nameKey(x.data.custName)));
      if(d){ portal.code = {rk, em, code:String(100000 + Math.floor(Math.random() * 899999)), root:d.id, nk:nameKey(d.data.custName), tries:0}; }
      return send(res, 200, {ok:true, message:'If these details match a current job, a 6-digit code is on its way to that email. It works for 10 minutes.'}); }
    if(p === '/rest/v1/rpc/rf_portal_code_check'){ const c = portal.code; if(!c || c.rk !== regKey(body.p_reg) || c.em !== String(body.p_email || '').toLowerCase().trim()) return send(res, 200, {error:'The code has expired. Ask for a new one.'});
      if(c.tries >= 5) return send(res, 200, {error:'Too many wrong codes. Ask for a new one.'}); if(c.code !== String(body.p_code)){ c.tries++; return send(res, 200, {error:'That code is not right.'}); }
      portal.code = null; const id = require('crypto').randomUUID(); portal.links.push({id, hash:'x' + id, root_id:c.root, rk:c.rk, nk:c.nk, via:'email', email:c.em, created_at:new Date().toISOString(), expires_at:new Date(Date.now() + 12 * 3600e3).toISOString(), uses:0});
      const tok = require('crypto').randomBytes(24).toString('base64url'); portal.sessions.push({hash:sha(tok), link:id, exp:Date.now() + 12 * 3600e3}); return send(res, 200, {session:tok}); }
    // v11.3 AikiBridge SME
    if(p === '/rest/v1/rpc/rf_sme_share_stats'){ const k = pkeys.find(x => x.code === String(body.p_code || '').toUpperCase().trim() && x.sme); if(!k) return send(res, 200, {ok:false});
      if(!k.consent_share) return send(res, 200, {ok:false, error:'no consent'}); const i = smestats.findIndex(x => x.code === k.code && x.month === body.p_month);
      const row = Object.assign({code:k.code, month:body.p_month, updated_at:ts()}, body.p_data || {}); if(i >= 0) smestats[i] = row; else smestats.push(row); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rf_sme_stats' && req.method === 'GET') return send(res, 200, smestats.slice().sort((a, b) => a.month < b.month ? 1 : -1));
    if(p === '/rest/v1/rpc/rf_sme_consent'){ const k = pkeys.find(x => x.code === String(body.p_code || '').toUpperCase().trim() && x.active !== false); if(!k) return send(res, 200, {ok:false, error:'unknown or inactive code'});
      if(!body.p_store) return send(res, 200, {ok:false, error:'storage consent is required'});
      Object.assign(k, {sme:true, consent_at:ts(), consent_share:!!body.p_share, tin:body.p_tin || k.tin || null, area:body.p_area || k.area || null});
      return send(res, 200, {ok:true, garage:k.garage, verified:!!k.verified_at, credit_limit:k.credit_limit || 0, credit_days:k.credit_days || 0}); }
    if(p === '/rest/v1/rpc/rf_sme_status'){ const k = pkeys.find(x => x.code === String(body.p_code || '').toUpperCase().trim() && x.active !== false && x.sme); if(!k) return send(res, 200, {ok:false});
      return send(res, 200, {ok:true, garage:k.garage, verified:!!k.verified_at, credit_limit:k.verified_at ? (k.credit_limit || 0) : 0, credit_days:k.verified_at ? (k.credit_days || 0) : 0, owed:k.credit_owed || 0, overdue:k.credit_overdue || 0, next_due:k.credit_next_due || null, stopped:!!k.credit_stopped}); }
    // v11.13 self-join (the rules themselves are tested on a real database: tests/db/sme-join.sql)
    if(['/rest/v1/rpc/rf_sme_open', '/rest/v1/rpc/rf_sme_join'].includes(p)){ if(global.SME_OLD) return send(res, 404, {code:'PGRST202', message:'Could not find the function public.rf_sme_open in the schema cache'});
      if((pub.get('sme_join') || {}).on === false || ((pub.get('sme_join') || {}).value || {}).on === false) return send(res, 200, {ok:false, error:'closed'});
      let j = smejoins.find(x => x.join_id === body.p_join); if(!j){ j = {join_id:body.p_join, code:'RF-' + require('crypto').randomBytes(9).toString('hex').toUpperCase().slice(0, 12), src:body.p_src, opened_at:ts(), done_at:null}; smejoins.push(j); }
      if(p.endsWith('open')) return send(res, 200, {ok:true, code:j.code});
      const ph = '234' + String(body.p_phone || '').replace(/\D/g, '').slice(-10), k0 = pkeys.find(k => k.code === j.code); if(k0) return send(res, 200, {ok:true, code:k0.code, garage:k0.garage, verified:false});
      if(!body.p_store) return send(res, 200, {ok:false, error:'consent'}); if(pkeys.some(k => k.phone === ph)) return send(res, 200, {ok:false, error:'phone_used'});
      pkeys.push({code:j.code, garage:body.p_garage, phone:ph, area:body.p_area, trades:body.p_trades, kind:'garage', active:true, sme:true, joined_self:true, consent_at:ts(), consent_share:false, verified_at:null, created_at:ts()}); j.done_at = ts();
      return send(res, 200, {ok:true, code:j.code, garage:body.p_garage, verified:false}); }
    // v11.15 automatic codes (rules tested on a real database: tests/db/join-code.sql)
    if(['/rest/v1/rpc/rf_join_code', '/rest/v1/rpc/rf_join_status'].includes(p)){ if(global.JOIN_OLD) return send(res, 404, {code:'PGRST202', message:'Could not find the function public.rf_join_code in the schema cache'});
      if(p.endsWith('status')){ const k = pkeys.find(x => x.code === body.p_code && x.active !== false); return send(res, 200, k ? {ok:true, approved:!k.joined_self || !!k.verified_at} : {ok:false, error:'off'}); }
      let k = pkeys.find(x => x.join_id === body.p_join); const ph = '234' + String(body.p_phone || '').replace(/\D/g, '').slice(-10);
      if(!k){ if(!body.p_store) return send(res, 200, {ok:false, error:'consent'}); if(pkeys.some(x => x.phone === ph && x.kind === body.p_kind)) return send(res, 200, {ok:false, error:'phone_used'});
        k = {code:'RF-' + require('crypto').randomBytes(9).toString('hex').toUpperCase().slice(0, 12), garage:body.p_name, kind:body.p_kind, active:true, joined_self:true, join_id:body.p_join, phone:ph, contact:body.p_contact, fleet_size:body.p_size, phone_word:'4821', phone_verified_at:null, verified_at:null, credit_limit:0, credit_days:0, created_at:ts()}; pkeys.push(k); }
      return send(res, 200, {ok:true, code:k.code, name:k.garage, approved:!!k.verified_at, word:k.phone_verified_at ? null : k.phone_word}); }
    if(p === '/rest/v1/rf_sme_joins'){ if(global.SME_OLD) return send(res, 404, {message:'relation does not exist'}); return send(res, 200, role(u) ? smejoins.map(x => ({opened_at:x.opened_at, done_at:x.done_at})) : []); }
    if(p === '/rest/v1/rf_partner_keys'){
      if(req.method === 'POST'){ if(role(u) !== 'admin') return send(res, 403, {message:'rls'}); const rows = Array.isArray(body) ? body : [body]; rows.forEach(r => pkeys.push(Object.assign({kind:'garage', active:true, credit_limit:0, credit_days:0, created_at:ts()}, r))); return send(res, 201, rows); }
      if(!role(u)) return send(res, 200, []);
      if(req.method === 'GET'){ const kind = url.searchParams.get('kind'), sme = url.searchParams.get('sme'); return send(res, 200, pkeys.filter(k => (!kind || k.kind === kind.replace('eq.', '')) && (!sme || !!k.sme === (sme === 'eq.true')) && (!url.searchParams.get('joined_self') || (k.joined_self && k.active !== false && !k.verified_at)))); }
      if(req.method === 'PATCH'){ if(role(u) !== 'admin' || myBr(u)) return send(res, 200, []); const code = url.searchParams.get('code').replace('eq.', ''), k = pkeys.find(k => k.code === code) || {};
        if('phone_word' in k){ if(body.verified_at && !k.phone_verified_at && !body.phone_verified_at) return send(res, 400, {code:'P0001', message:'Confirm the phone number first, then approve.'}); if(k.revoked_at && body.active) return send(res, 400, {code:'P0001', message:'This code was cancelled for good. Make a new one.'}); }
        Object.assign(k, body); return send(res, 204); }
    }
    if(p === '/rest/v1/rf_partner_quotes'){
      if(!role(u)) return send(res, req.method === 'GET' ? 200 : 403, req.method === 'GET' ? [] : {message:'rls'});
      if(req.method === 'POST'){ const rows = Array.isArray(body) ? body : [body]; rows.forEach(r => pquotes.unshift(Object.assign({id:'00000000-0000-4000-8000-' + String(++seq).padStart(12, '0'), created_at:ts(), status:'pending'}, r))); return send(res, 201, rows); }
      if(req.method === 'GET') return send(res, 200, pquotes);
      if(req.method === 'PATCH'){ const id = url.searchParams.get('id').replace('eq.', ''); Object.assign(pquotes.find(q => q.id === id) || {}, body); return send(res, 204); }
    }
    if(p === '/rest/v1/rf_fleet_due'){ if(!role(u)) return send(res, 200, []); return send(res, 200, [...fdue.values()]); }
    if(p === '/rest/v1/rpc/rf_fleet_feed'){ const k = pkeys.find(x => x.code === String(body.p_code || '').toUpperCase().trim() && x.active); if(!k) return send(res, 200, {error:'This code is not active. Ask Robotik Fix for your code.'});
      const mine = porders.filter(o => o.code === k.code);
      return send(res, 200, {name:k.garage, kind:k.kind, orders:mine.map(o => ({ref:o.data.ref, track_no:o.track_no, status:o.status, note:o.hq_note || null, created_at:o.created_at, updated_at:o.updated_at, service:o.data.service, vehicles:o.data.vehicles, vehicleIds:o.data.vehicleIds || [], invoice_no:o.invoice_no || null, invoice_total:o.invoice_total || null, invoice_paid:o.invoice_paid || null})),
        quotes:pquotes.filter(q => q.code === k.code), balance:mine.filter(o => o.status !== 'cancelled').reduce((s2, o) => s2 + Math.max(0, (o.invoice_total || 0) - (o.invoice_paid || 0)), 0), unpaid:mine.filter(o => (o.invoice_total || 0) > (o.invoice_paid || 0) + 0.5).length, credit:{limit:k.credit_limit, days:k.credit_days}}); }
    if(p === '/rest/v1/rpc/rf_fleet_quote_decide'){ const c = String(body.p_code || '').toUpperCase(); if(!pkeys.some(k => k.code === c && k.active)) return send(res, 200, {error:'This code is not active.'});
      const q = pquotes.find(x => x.id === body.p_id && x.code === c && x.status === 'pending'); if(!q) return send(res, 200, {error:'This quote was already answered or withdrawn.'});
      Object.assign(q, {status:body.p_decision, decided_at:ts(), decided_by:body.p_name, decision_note:body.p_note}); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rpc/rf_fleet_share_due'){ const k = pkeys.find(x => x.code === String(body.p_code || '').toUpperCase() && x.active); if(!k) return send(res, 200, {error:'This code is not active.'}); fdue.set(k.code, {code:k.code, fleet:k.garage, data:body.p_data, updated_at:ts()}); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rf_partner_orders'){
      if(req.method === 'POST'){ const rows = Array.isArray(body) ? body : [body]; for(const r of rows){ if(!r.garage || (r.status && r.status !== 'new')) return send(res, 403, {message:'rls'});
        if(!SERVICES.includes((r.data || {}).service)) return send(res, 400, {message:'Unknown service', code:'P0001'}); porders.unshift({id:'po-' + (++seq), created_at:ts(), updated_at:ts(), garage:r.garage, data:r.data || {}, code:r.code || null, status:'new', handled_by:null, track_no:'PO-' + (1000 + porders.length + 1)}); } return send(res, 201); }
      if(!u || !role(u)) return send(res, 200, []);
      if(req.method === 'GET'){ let rows = porders; const id = url.searchParams.get('id'), sel = url.searchParams.get('select') || '*';   // like the real one: only the columns asked for
        if(id) rows = rows.filter(o => o.id === id.replace('eq.', '')); if(url.searchParams.get('collection_photo') === 'not.is.null') rows = rows.filter(o => o.collection_photo);
        (global.PO_READS = global.PO_READS || []).push(sel);
        return send(res, 200, sel === '*' ? rows : rows.map(o => Object.fromEntries(sel.split(',').map(k => [k, o[k] === undefined ? null : o[k]])))); }
      if(req.method === 'PATCH'){ if(!['admin','cashier'].includes(role(u))) return send(res, 200, []); const id = url.searchParams.get('id').replace('eq.', ''); Object.assign(porders.find(o => o.id === id), body); return send(res, 204); }
    }
    // v10.6 vehicle request links (mirrors 14-… and 16-fleet-cloud-hardening-10.6.3.sql: company approval rules, chains of line managers)
    if(/^\/rest\/v1\/rpc\/fc_vr_(me|request|act)$/.test(p)){
      const H = t => require('crypto').createHash('sha256').update(String(t || '')).digest('hex'), live = k => [...records.values()].filter(r => r.kind === k && !r.deleted);
      const tok = String(body.p_token || ''), me = tok.length >= 24 && live('fstaff').find(r => r.data.tokenHash === H(tok) && r.data.active !== false);
      if(me && me.data.tokenExp && me.data.tokenExp < ts()) return send(res, 200, {ok:false, error:'This link has expired. Ask your fleet manager for a new one.'});
      if(!me) return send(res, 200, {ok:false, error:'This link is not valid any more. Ask your fleet manager for a new one.'});
      const pol = Object.assign({line:'staff', levels:1, final:'approve'}, fc.vrPolicy || {});
      const chainOf = s0 => { const out = []; if(pol.line === 'off') return out; let cur = s0; while(out.length < pol.levels){ const n = live('fstaff').find(r => r.id === cur.data.lineMgrId && r.data.active !== false); if(!n || n.id === s0.id || out.includes(n)) break; out.push(n); cur = n; } return out; };
      const chain = chainOf(me), lm = chain[0], put = (id, data) => { const o = records.get(id); records.set(id, {id, kind:'fbook', data:Object.assign(o ? o.data : {}, data, {_rev:(o ? o.rev : 0) + 1}), deleted:false, rev:(o ? o.rev : 0) + 1, updated_at:ts(), updated_by:'link'}); };
      if(p.endsWith('_me')){ const tv = id => { const t = records.get(id); return t ? ((t.data.plate || '') + ' ' + (t.data.model || '')).trim() : null; }, dv = id => { const d = records.get(id); return d ? d.data : {}; };
        return send(res, 200, {ok:true, company:fc.fleetName || 'Test fleet', tz:fc.tz || 'Africa/Lagos', linkExpires:me.data.tokenExp || null, policy:pol, approvers:chain.map(x => x.data.name), name:me.data.name, dept:me.data.dept || null, canRequest:me.data.canRequest !== false, lineManager:lm ? {name:lm.data.name, phone:lm.data.phone || null} : null,
          mine:live('fbook').filter(b => b.data.staffId === me.id).sort((a, b) => String(b.data.from).localeCompare(String(a.data.from))).slice(0, 20).map(b => ({id:b.id, no:b.data.no, from:b.data.from, to:b.data.to, status:b.data.status, purpose:b.data.purpose, destination:b.data.destination, note:b.data.note || null, waitingFor:b.data.status === 'line' ? b.data.lineMgr || null : null, vehicle:tv(b.data.vehicleId), driver:dv(b.data.driverId).name || null, driverPhone:dv(b.data.driverId).phone || null})),
          toApprove:live('fbook').filter(b => b.data.status === 'line' && b.data.lineMgrId === me.id).map(b => ({id:b.id, no:b.data.no, requester:b.data.requester, dept:b.data.dept, from:b.data.from, to:b.data.to, purpose:b.data.purpose, destination:b.data.destination, passengers:b.data.passengers, step:(b.data.lineStep || 0) + 1, steps:Math.max((b.data.approvers || []).length, 1)}))}); }
      if(p.endsWith('_request')){ if(me.data.canRequest === false) return send(res, 200, {ok:false, error:'Your link is for approving requests only.'});
        const re = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/; if(!re.test(body.p_from || '') || !re.test(body.p_to || '')) return send(res, 200, {ok:false, error:'Enter the start and end date and time.'});
        const f = new Date(body.p_from + ':00Z').getTime() + (body.p_tz || 0) * 6e4, t = new Date(body.p_to + ':00Z').getTime() + (body.p_tz || 0) * 6e4;
        if(t <= f) return send(res, 200, {ok:false, error:'The end must be after the start.'}); if(f < Date.now() - 36e5) return send(res, 200, {ok:false, error:'The start is in the past.'});
        if(String(body.p_purpose || '').trim().length < 3) return send(res, 200, {ok:false, error:'Say what the vehicle is for.'});
        const dup = live('fbook').find(b => b.data.staffId === me.id && b.data.from === body.p_from && b.data.to === body.p_to && String(b.data.purpose).toLowerCase() === String(body.p_purpose).trim().toLowerCase() && ['line', 'requested', 'approved'].includes(b.data.status));
        if(dup) return send(res, 200, {ok:true, id:dup.id, status:dup.data.status, duplicate:true});
        if(live('fbook').filter(b => b.data.staffId === me.id && ['line', 'requested', 'approved'].includes(b.data.status)).length >= 5) return send(res, 200, {ok:false, error:'You already have 5 open requests.'});
        if(pol.line === 'always' && !lm) return send(res, 200, {ok:false, error:'Your company needs a line manager to approve every request, and none is set for you. Ask your fleet manager.'});
        const id = 'vr_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), st = lm ? 'line' : 'requested';
        put(id, {no:'BK-' + id.slice(-6).toUpperCase(), status:st, source:'link', staffId:me.id, requester:me.data.name, dept:me.data.dept || null, lineMgrId:lm ? lm.id : null, lineMgr:lm ? lm.data.name : null, approvers:chain.map(x => x.id), lineStep:0, from:body.p_from, to:body.p_to, purpose:String(body.p_purpose).trim(), destination:body.p_destination || '', passengers:body.p_passengers || 0, requestedAt:ts(), by:me.data.name});
        return send(res, 200, {ok:true, id, status:st}); }
      const b = records.get(body.p_id); if(!b || b.kind !== 'fbook' || b.deleted) return send(res, 200, {ok:false, error:'Request not found.'});
      if(body.p_action === 'cancel'){ if(b.data.staffId !== me.id) return send(res, 200, {ok:false, error:'You can only cancel your own requests.'}); if(!['line', 'requested', 'approved'].includes(b.data.status)) return send(res, 200, {ok:false, error:'This request can no longer be cancelled.'});
        put(b.id, {status:'cancelled', cancelledAt:ts(), cancelledBy:me.data.name}); return send(res, 200, {ok:true, status:'cancelled'}); }
      if(['approve', 'decline'].includes(body.p_action)){ if(b.data.lineMgrId !== me.id) return send(res, 200, {ok:false, error:'Only the line manager can decide on this request.'}); if(b.data.status !== 'line') return send(res, 200, {ok:false, error:'This request has already been decided.'});
        if(body.p_action === 'decline' && String(body.p_note || '').trim().length < 2) return send(res, 200, {ok:false, error:'Give a reason for declining.'});
        const ap = b.data.approvers || [b.data.lineMgrId], step = b.data.lineStep || 0, entry = {step:step + 1, by:me.data.name, byId:me.id, at:ts(), decision:body.p_action, note:body.p_note || ''}, log = (b.data.lineLog || []).concat([entry]);
        if(body.p_action === 'approve' && step + 1 < ap.length){ const nx = records.get(ap[step + 1]); put(b.id, {status:'line', lineStep:step + 1, lineMgrId:ap[step + 1], lineMgr:nx ? nx.data.name : '', lineLog:log}); return send(res, 200, {ok:true, status:'line', next:nx ? nx.data.name : ''}); }
        const st = body.p_action === 'approve' ? 'requested' : 'declined'; put(b.id, Object.assign({status:st, lineBy:me.data.name, lineAt:ts(), lineDecision:body.p_action, lineNote:body.p_note || '', lineLog:log}, st === 'declined' ? {note:'Line manager: ' + body.p_note} : {})); return send(res, 200, {ok:true, status:st}); }
      return send(res, 200, {ok:false, error:'Unknown action.'});
    }
    if(p === '/rest/v1/rpc/rf_adverts_live'){ const t = new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Lagos'}).format(new Date());   /* 10.6.4: Lagos date, as the database */ return send(res, 200, adverts.filter(a => a.active && a.starts <= t && (!a.ends || a.ends >= t) && (a.audience === 'all' || body.p_code)).sort((a, b) => b.priority - a.priority).map(a => ({id:a.id, title:a.title, body:a.body, image:a.image, cta:a.cta, link:a.link, price:a.price, ends:a.ends, updated_at:a.updated_at}))); }
    if(p === '/rest/v1/rpc/rf_advert_hit'){ const a = adverts.find(x => x.id === body.p_id); if(a && a.active){ if(body.p_kind === 'view') a.views++; if(body.p_kind === 'click') a.clicks++; } return send(res, 204); }
    if(p === '/rest/v1/rpc/rf_partner_track'){ const mine = porders.filter(o => body.p_code ? o.code === String(body.p_code).toUpperCase() : (body.p_refs || []).includes((o.data || {}).ref));
      const pick = o => ({ref:o.data.ref, track_no:o.track_no, status:o.status, created_at:o.created_at, updated_at:o.updated_at, pickup_at:o.pickup_at || null, pickup_note:o.pickup_note || null, collected_at:o.collected_at || null, collected_from:o.collected_from || null, collected_items:o.collected_items || null, evidence:!!o.collection_photo, returned_at:o.returned_at || null, invoice_no:o.invoice_no || null, invoice_total:o.invoice_total == null ? null : o.invoice_total, invoice_paid:o.invoice_paid == null ? null : o.invoice_paid});
      if(body.p_code) return send(res, 200, {orders:mine.map(pick), balance:mine.filter(o => o.status !== 'cancelled').reduce((s2, o) => s2 + Math.max(0, (o.invoice_total || 0) - (o.invoice_paid || 0)), 0), unpaid:mine.filter(o => (o.invoice_total || 0) > (o.invoice_paid || 0)).length, verified:true});
      return send(res, 200, {orders:mine.map(pick), verified:false}); }
    if(p === '/rest/v1/rpc/rf_approval_get'){ const a = approvals.get(body.p_token); if(!a) return send(res, 200, {error:'This approval link is not valid.'}); if(!a.seen_at) a.seen_at = ts(); return send(res, 200, {data:a.data, status:a.status, expired:false, decided_name:a.decided_name, decided_at:a.decided_at}); }
    if(p === '/rest/v1/rpc/rf_approval_decide'){ const a = approvals.get(body.p_token); if(!a) return send(res, 400, {message:'This approval link is not valid.'}); if(a.status !== 'pending') return send(res, 400, {message:'This quotation was already ' + a.status + '.'}); if(!body.p_name || body.p_name.length < 2) return send(res, 400, {message:'Please type your full name.'});
      if(body.p_lines && body.p_decision === 'approved' && !body.p_lines.some(x => x.ok)) return send(res, 400, {message:'Tick at least one line to approve, or decline the quotation.'});
      Object.assign(a, {status:body.p_decision, decided_name:body.p_name, decided_note:body.p_note, decided_at:ts(), decided_lines:body.p_decision === 'approved' ? (body.p_lines || null) : null}); return send(res, 200, {status:a.status, decided_at:a.decided_at, lines:a.decided_lines}); }
    if(p === '/rest/v1/rf_approvals'){ const u2 = userByTok(req.headers.authorization); if(!u2) return send(res, 401, {message:'JWT invalid'}); if(!role(u2)) return send(res, req.method === 'GET' ? 200 : 403, req.method === 'GET' ? [] : {message:'permission denied', code:'42501'});   // as row security: no rows
      if(req.method === 'POST'){ approvals.set(body.token, Object.assign({status:'pending', created_at:ts()}, body)); return send(res, 201); }
      let rows = [...approvals.values()]; const tq = url.searchParams.get('token'); if(tq) rows = rows.filter(a => 'eq.' + a.token === tq);
      const dq = url.searchParams.get('doc_id'); if(dq) rows = rows.filter(a => 'eq.' + a.doc_id === dq);
      const sq = url.searchParams.get('status'); if(sq) rows = rows.filter(a => /^eq\./.test(sq) ? 'eq.' + a.status === sq : a.status !== 'pending'); return send(res, 200, rows); }
    if(p === '/functions/v1/reconcile-payments'){ pay.reconcileCalls++; const w = pay.intents.filter(i => i.status === 'pending'); w.forEach(i => { if(i.paidOnPaystack){ i.status = 'posted'; pay.ledger.push({reference:i.reference, doc_id:i.doc_id, doc_no:i.doc_no, amount_kobo:i.amount_kobo, currency:'NGN', posted_at:ts(), posted_via:'reconcile', channel:'card'}); } }); return send(res, 200, {ok:true, checked:w.length, posted:w.filter(i => i.status === 'posted').length, waiting:w.filter(i => i.status === 'pending').length, review:0, abandoned:0, failed:0}); }
    if(p.startsWith('/functions/v1/') && !['/functions/v1/addon-licence', '/functions/v1/licence-shop'].includes(p)) return send(res, 404, {message:'not deployed'});
    if(p === '/auth/v1/logout') return send(res, 204);
    if(p === '/rest/v1/rf_public'){
      if(req.method === 'GET'){ const k = (url.searchParams.get('key') || '').replace('eq.', ''); return send(res, 200, pub.has(k) ? [pub.get(k)] : []); }
      if(req.method === 'POST'){ if(role(u) !== 'admin') return send(res, 403, {message:'rls'}); body.forEach(r => pub.set(r.key, r)); return send(res, 201); }
    }
    if(p.startsWith('/rest/') && !u) return send(res, 401, {message:'JWT invalid'});
    if(p === '/rest/v1/rpc/fc_vr_policy') return send(res, 200, Object.assign({line:'staff', levels:1, final:'approve'}, fc.vrPolicy || {}, {tz:fc.tz || 'Africa/Lagos'}));
    if(p === '/rest/v1/rpc/fc_vr_policy_set'){ if(role(u) !== 'admin') return send(res, 400, {message:'Only an admin can change the approval rules.', code:'P0001'});
      const v = {line:(body.p || {}).line || 'staff', levels:Number((body.p || {}).levels) || 1, final:(body.p || {}).final || 'approve'};
      if(!['staff', 'always', 'off'].includes(v.line) || !(v.levels >= 1 && v.levels <= 3) || !['approve', 'admin'].includes(v.final)) return send(res, 400, {message:'Approval rules not valid', code:'P0001'});
      fc.vrPolicy = v; return send(res, 200, v); }
    if(p === '/rest/v1/rpc/rf_next_number'){ if(!role(u)) return send(res, 400, {message:'Not an approved staff member'});
      const cur = counters.get(body.p_key); const v = Math.max(cur || 0, body.p_min || 1); counters.set(body.p_key, v + 1); return send(res, 200, v); }
    if(p === '/rest/v1/rf_adverts'){ if(!['admin','cashier'].includes(role(u))) return send(res, 403, {message:'denied'}); const idq = (url.searchParams.get('id') || '').replace('eq.', '');
      if(req.method === 'GET') return send(res, 200, adverts.filter(a => !idq || a.id === idq));
      if(req.method === 'POST'){ const a = Object.assign({id:'ad-' + (adverts.length + 1), created_at:ts(), views:0, clicks:0, priority:0, audience:'all', active:true}, body); adverts.push(a); return send(res, 201); }
      if(req.method === 'PATCH'){ Object.assign(adverts.find(a => a.id === idq) || {}, body); return send(res, 204); }
      if(req.method === 'DELETE'){ const i = adverts.findIndex(a => a.id === idq); if(i >= 0) adverts.splice(i, 1); return send(res, 204); } }
    if(['/rest/v1/rf_payment_intents', '/rest/v1/rf_payment_ledger', '/rest/v1/rf_payment_review'].includes(p)){ if(!['admin','cashier'].includes(role(u))) return send(res, 200, []); return send(res, 200, p.endsWith('intents') ? pay.intents : p.endsWith('ledger') ? pay.ledger : pay.reviews); }
    if(p === '/rest/v1/rpc/rf_resolve_payment_review'){ if(!['admin','cashier'].includes(role(u))) return send(res, 400, {message:'Only an Admin or Cashier can close a payment review.'}); if(String(body.p_note || '').trim().length < 10) return send(res, 400, {message:'Write what was done (at least 10 characters).'});
      const r = pay.reviews.find(x => x.reference === body.p_reference && !x.resolved_at); if(!r) return send(res, 400, {message:'Open review not found.'}); Object.assign(r, {resolved_at:ts(), resolved_by:staffName(u), resolution:body.p_note}); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rf_conflicts'){ const r = role(u); let rows = conflicts.filter(c => ['admin','cashier'].includes(r) || c.by_user === u.id); if(url.searchParams.get('status')) rows = rows.filter(c => 'eq.' + c.status === url.searchParams.get('status')); return send(res, 200, rows.slice().reverse()); }
    if(p === '/rest/v1/rpc/rf_conflict_resolve'){ if(!['admin','cashier'].includes(role(u))) return send(res, 400, {message:'Only an Admin or Cashier can resolve conflicts.'});
      const c = conflicts.find(x => x.id === body.p_id); if(!c || c.status !== 'open') return send(res, 400, {message:'This conflict was already resolved.'});
      if(body.p_choice === 'server'){ Object.assign(c, {status:'kept_server', resolved_name:staffName(u)}); return send(res, 200, {ok:true}); }
      const cur = records.get(c.record_id); const chosen = Object.assign({}, body.p_choice === 'incoming' ? c.incoming_data : body.p_data, {_baseRev:cur.rev, _by:staffName(u), _at:new Date().toISOString()});
      writeRec(u, {id:cur.id, kind:cur.kind, data:chosen, deleted:body.p_choice === 'incoming' ? c.incoming_deleted : false}); Object.assign(c, {status:body.p_choice === 'incoming' ? 'used_incoming' : 'merged', resolved_name:staffName(u)}); return send(res, 200, {ok:true}); }
    if(p === '/rest/v1/rpc/rf_addon_status'){ if(!role(u)) return send(res, 200, null); const a = addon.row; return send(res, 200, {garageId:addon.garageId, myBranches:myBr(u), multibranch:a ? {expires:a.expires, graceUntil:a.expires, source:a.source, branches:0, active:addonActive(), inGrace:false} : null}); }
    if(p === '/rest/v1/rpc/rf_vehicle_history'){ if(!role(u)) return send(res, 400, {message:'Sign in first.'}); const k = String(body.p_plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const rows = [...records.values()].filter(r => r.kind === 'doc' && !r.deleted && String((r.data||{}).vehReg || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === k && ['JOB CARD','INVOICE','INSPECTION REPORT','DIAGNOSTIC REPORT'].includes(r.data.type))
        .map(r => ({date:r.data.date, type:r.data.type, no:r.data.docNo, branch:r.data.branch || 'main', branchName:((records.get(r.data.branch || 'main') || {}).data || {}).name || 'Main', km:r.data.vehKm, complaint:r.data.jcComplaint, work:(r.data.labour || []).concat(r.data.parts || []).map(l => l.desc)}));
      return send(res, 200, rows); }
    if(p === '/functions/v1/addon-licence'){ const s0 = u && staff.find(x => x.user_id === u.id && x.active); if(!s0 || s0.role !== 'admin' || myBr(u)) return send(res, 403, {ok:false, error:'Only head office (an Admin not limited to a branch) can add a licence.'});
      const m = /^RBK1\.TEST-(\d{4}-\d{2}-\d{2})-([a-z]+)$/.exec(String(body.key || '')); if(!m) return send(res, 400, {ok:false, error:'This key was not issued by Robotik, or it was changed.'});
      addon.row = {expires:m[1], source:m[2] === 'online' ? 'online' : 'key'}; return send(res, 200, {ok:true, expires:m[1], branches:0}); }
    if(p === '/functions/v1/licence-shop'){ if(body.action === 'price') return send(res, 200, {ok:true, price:250000});
      if(body.action === 'start'){ addon.shopRef = 'RBL-' + body.garageId + '-1'; addon.paid = false; return send(res, 200, {ok:true, url:'https://checkout.paystack.com/test', reference:addon.shopRef}); }
      if(body.action === 'fetch') return addon.paid ? send(res, 200, {ok:true, key:'RBK1.TEST-' + new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10) + '-online'}) : send(res, 200, {ok:false, pending:true, error:'Paystack has not confirmed this payment yet.'}); }
    if(p === '/rest/v1/rf_staff'){
      if(req.method === 'GET'){ const f = url.searchParams.get('user_id'); let rows = staff.filter(s => s.user_id === u.id || role(u)); if(f) rows = rows.filter(s => s.user_id === f.replace('eq.', '')); return send(res, 200, rows); }
      if(req.method === 'PATCH'){ if(role(u) !== 'admin') return send(res, 200, []); const id = url.searchParams.get('user_id').replace('eq.', ''); const s = staff.find(s => s.user_id === id);
        const next = Object.assign({}, s, body); if(s.role === 'admin' && s.active && (next.role !== 'admin' || !next.active) && !staff.some(x => x !== s && x.role === 'admin' && x.active)) return send(res, 400, {message:'There must be at least one active Admin'});
        Object.assign(s, body); return send(res, 204); }
    }
    if(p === '/rest/v1/rf_history' && global.HIST){ if(role(u) !== 'admin') return send(res, 200, []); const sel = url.searchParams.get('select').split(','); global.HIST_SEL = sel;   // v11.14: "alias:column->>word", as the real one answers
      return send(res, 200, global.HIST.map(h => Object.fromEntries(sel.map(c => { const m = c.match(/^(\w+):(\w+)->>(\w+)$/); return m ? [m[1], (h[m[2]] || {})[m[3]] == null ? null : String((h[m[2]] || {})[m[3]])] : [c, h[c] === undefined ? null : h[c]]; })))); }
    if(p === '/rest/v1/rpc/rf_db_health_view'){ if(global.DBH === undefined) return send(res, 404, {code:'PGRST202', message:'Could not find the function public.rf_db_health_view'}); if(role(u) !== 'admin') return send(res, 400, {message:'Only a head-office admin can see this.'}); return send(res, 200, global.DBH); }
    if(p === '/rest/v1/rf_records'){
      if(req.method === 'GET'){
        let rows = [...records.values()].filter(r => canRead(u, r.kind, r.data));
        for(const [k, v] of url.searchParams){ if(['select','order','limit','offset','on_conflict'].includes(k)) continue;
          const [op, ...rest] = v.split('.'); const val = rest.join('.');
          const get = r => k === 'data->>docId' ? (r.data||{}).docId : String(r[k]);
          if(op === 'in'){ const set = new Set(val.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, ''))); (global.PH_READS = global.PH_READS || []).push(set.size); rows = rows.filter(r => set.has(String(get(r)))); continue; }
          rows = rows.filter(r => op === 'eq' ? String(get(r)) === val : op === 'neq' ? String(get(r)) !== val : op === 'gt' ? new Date(get(r)) > new Date(val) : true); }
        rows.sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id));
        const off = +url.searchParams.get('offset') || 0, lim = +url.searchParams.get('limit') || 1000;
        return send(res, 200, rows.slice(off, off + lim));
      }
      if(req.method === 'POST'){
        for(const r of body){ const old = records.get(r.id);
          if(r.kind === 'branch' && r.id !== 'main' && !old && !r.deleted && !addonActive()) return send(res, 400, {code:'P0001', message:'More than one branch needs the Multi-branch add-on. Settings → Branches shows how to get it.'});
          if(r.kind === 'bxfer' && !old && !addonActive()) return send(res, 400, {code:'P0001', message:'Transfers between branches need the Multi-branch add-on.'});
          { const br = myBr(u); if(br && !BRS.includes(r.kind) && r.kind !== 'bxfer' && r.kind !== 'bcharge' && !(r.data || {}).branch) r.data = Object.assign({}, r.data, {branch:old && old.data.branch || br[0]}); }
          if((old && !canWrite(u, old.kind, old.data)) || !canWrite(u, r.kind, r.data) || (r.deleted && r.kind === 'doc' && role(u) !== 'admin')) return send(res, 403, {code:'42501', message:'new row violates row-level security policy for table "rf_records"'}); }
        const out = body.map(r => writeRec(u, r));
        if(/return=representation/.test(req.headers.prefer || '')) return send(res, 201, out.filter(r => canRead(u, r.kind, r.data)).map(r => ({id:r.id, kind:r.kind, data:r.data, deleted:r.deleted, updated_at:r.updated_at, rev:r.rev})));
        return send(res, 201);
      }
    }
    send(res, 404, {message:'not found ' + p});
  });
});
srv.listen(+process.env.PORT || 54321, () => console.log('mock supabase on', srv.address().port));
const SERVICES = ['brake','drum','wheel','mount','rotate','balance','align','combo','tyre','other','service','repair','diag','lube','ac','elec','body','paint','fleet'];
function mockFamily(root){ const fam = new Set([root]); let grew = true; while(grew){ grew = false; [...records.values()].filter(l => l.kind === 'joblink' && !l.deleted).forEach(l => { const a = l.data.from, b = l.data.to; if(fam.has(a) && !fam.has(b)){ fam.add(b); grew = true; } if(fam.has(b) && !fam.has(a)){ fam.add(a); grew = true; } }); } return fam; }
module.exports = {lock, smestats, smejoins, portal, ts:() => ts(), addon, fc, mfa, totp, pkeys, pquotes, fdue, media, portalHits, srv, approvals, records, conflicts, adverts, pay, staff, users, porders, pub, setOffline:v => global.offline = v};
