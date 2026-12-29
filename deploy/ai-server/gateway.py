#!/usr/bin/env python3
# (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE.
"""Robotik AI gateway — the only door to Ollama on the VPS.

Ollama has no sign-in of its own, so it is never exposed directly. This small gateway (Python standard library only):
  • answers only the Robotik apps' web address(es) (browser Origin check + CORS);
  • v1.1: requires a signed-in Robotik account (Supabase access token, checked with that project's auth server and cached
    for at most 5 minutes) and gives each account its own quota, on top of the per-address limit;
  • passes on only /api/chat, /api/embed and /api/tags, only for the approved models, never streaming;
  • refuses big requests (photos are shrunk by the apps first) and limits each address per minute and per day;
  • never writes questions, records, photos or answers to disk or to the log — only counts.
  • v1.2 (ROBOTIK 11.2): production refuses to start without sign-in checking; a project can also require the account to be
    an ACTIVE member (an RPC such as rf_ai_allowed, which honours two-step sign-in), so a self-made sign-up gets nothing;
    each project has its own daily ceiling, so one company cannot use up the server; failed sign-ins are limited per
    address before the auth server is asked.
  • v1.3 (ROBOTIK 11.16): /tech is the MechSabi Technical Information Centre (tech.py), with its own limits.
Caddy in front of it provides HTTPS. Settings come from environment variables (see .env.example)."""
import json, os, time, threading, queue, urllib.request, urllib.error, hashlib, base64
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
try: import tech
except Exception as e: tech = None; print("Technical Centre not loaded: " + type(e).__name__, flush=True)   # the AI chat keeps working without it

UPSTREAM = os.environ.get('OLLAMA_URL', 'http://ollama:11434').rstrip('/')
ORIGINS = {o.strip().rstrip('/') for o in os.environ.get('ALLOWED_ORIGINS', 'https://robotikfix.github.io').split(',') if o.strip()}
MODELS = {m.strip() for m in os.environ.get('ALLOWED_MODELS', 'phi4-mini,qwen2.5vl:7b,nomic-embed-text').split(',') if m.strip()}
MAX_BODY = int(os.environ.get('MAX_BODY_BYTES', str(6 * 1024 * 1024)))
PER_MIN = int(os.environ.get('LIMIT_PER_MINUTE', '20'))
PER_DAY = int(os.environ.get('LIMIT_PER_DAY', '400'))
MAX_TOKENS = int(os.environ.get('MAX_TOKENS', '900'))
TIMEOUT = int(os.environ.get('UPSTREAM_TIMEOUT', '300'))
SLOW_AFTER = float(os.environ.get('SLOW_AFTER', '80'))
BUSY = threading.BoundedSemaphore(int(os.environ.get('MAX_PARALLEL', '2')))   # a CPU server answers a few at a time
MAX_ANSWER = int(os.environ.get('MAX_ANSWER_CHARS', '6000'))
AUTH_MODE = os.environ.get('AUTH_MODE', 'supabase').strip().lower()          # 'supabase' (default) or 'none' (testing only)
# SUPABASE_PROJECTS: url=anon-key pairs separated by ';' — every project whose signed-in users may use the AI (MyGarage, HQ, Fleet Cloud…)
# v1.2: optionally url=anon-key|member-rpc — the RPC (e.g. rf_ai_allowed) must answer true for the signed-in user
PROJECTS, MEMBER_RPC = {}, {}
for item in os.environ.get('SUPABASE_PROJECTS', '').split(';'):
    if '=' in item:
        u, k = item.split('=', 1); u = u.strip().rstrip('/'); k, _, rpc = k.partition('|')
        if u.startswith('https://') or u.startswith('http://127.0.0.1') or u.startswith('http://localhost'):
            PROJECTS[u] = k.strip()
            if rpc.strip(): MEMBER_RPC[u] = ''.join(ch for ch in rpc.strip() if ch.isalnum() or ch == '_')
PROJECT_DAY = int(os.environ.get('PROJECT_LIMIT_PER_DAY', '3000'))      # all accounts of one project together
BAD_PER_MIN = int(os.environ.get('UNAUTH_LIMIT_PER_MINUTE', '30'))      # failed sign-in checks per address
USER_MIN = int(os.environ.get('USER_LIMIT_PER_MINUTE', '10'))
USER_DAY = int(os.environ.get('USER_LIMIT_PER_DAY', '100'))
PATHS = {'/api/chat', '/api/embed', '/api/tags'} | ({'/tech'} if tech and tech.ready() else set())
TECH = tech.Tech(UPSTREAM, MODELS, BUSY) if tech and tech.ready() else None
TECH_MIN, TECH_DAY = int(os.environ.get('TECH_PER_MINUTE', '40')), int(os.environ.get('TECH_PER_DAY', '2500'))
TECH_AI = {'answer', 'photo'}                                   # these also count against the person's AI limit
TECH_CODE = {'me', 'vin', 'recalls', 'search', 'answer', 'photo', 'specs', 'compare', 'doc_list', 'doc_view', 'doc_open', 'case_list', 'case_add', 'sources'}
_tok = {}   # sha256(token) -> (account, valid_until); never the token itself
_lock, _hits, _stats = threading.Lock(), {}, {'ok': 0, 'refused': 0, 'busy': 0, 'errors': 0, 'unauthorised': 0}

def model_ok(m):
    m = str(m or '')
    return m in MODELS or (m.endswith(':latest') and m[:-7] in MODELS)

def b64json(part):
    try: return json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4)))
    except Exception: return None

def account(auth_header):
    """Return 'project:user-id' for a valid signed-in token, else None. The token is checked by the project's own auth server."""
    if AUTH_MODE == 'none': return 'anonymous'
    if not auth_header.startswith('Bearer '): return None
    tok = auth_header[7:].strip(); parts = tok.split('.')
    if len(parts) != 3 or len(tok) > 4096: return None
    h, now = hashlib.sha256(tok.encode()).hexdigest(), time.time()
    with _lock:
        c = _tok.get(h)
        if c and c[1] > now: return c[0]
    pl = b64json(parts[1]) or {}
    if not isinstance(pl, dict) or float(pl.get('exp') or 0) < now: return None
    iss = str(pl.get('iss') or '').rstrip('/')
    proj = next((u for u in PROJECTS if iss == u + '/auth/v1' or iss == u), None)
    # a self-hosted project may sign tokens with another issuer name: then ask each of our own projects (not *.supabase.co)
    cands = [proj] if proj else [u for u in PROJECTS if not u.endswith('.supabase.co')][:4]
    uid = ''
    for c in cands:
        try:
            req = urllib.request.Request(c + '/auth/v1/user', headers={'apikey': PROJECTS[c], 'Authorization': 'Bearer ' + tok})
            with urllib.request.urlopen(req, timeout=10) as r: u = json.loads(r.read())
            uid = str(u.get('id') or '')
            if uid: proj = c; break
        except Exception: continue
    if not uid: return None
    if proj in MEMBER_RPC:                                        # v1.2: only active members of the company (two-step sign-in honoured)
        try:
            req = urllib.request.Request(proj + '/rest/v1/rpc/' + MEMBER_RPC[proj], data=b'{}', method='POST',
                                         headers={'apikey': PROJECTS[proj], 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=10) as r: okm = json.loads(r.read() or b'false')
        except Exception: return None
        if okm is not True: return None
    acct = proj.split('//', 1)[1].split('.', 1)[0] + ':' + uid
    with _lock:
        if len(_tok) > 20000: _tok.clear()
        _tok[h] = (acct, min(float(pl['exp']), now + 300), proj)
    return acct

def allow(ip, per_min=None, per_day=None, count=True):
    per_min, per_day = per_min or PER_MIN, per_day or PER_DAY
    now = time.time()
    with _lock:
        h = [t for t in _hits.get(ip, []) if now - t < 86400]
        if len(h) >= per_day or sum(1 for t in h if now - t < 60) >= per_min:
            _hits[ip] = h; return False
        if count: h.append(now)
        _hits[ip] = h
        if len(_hits) > 50000:                                  # forget idle addresses
            for k in [k for k, v in _hits.items() if not v or now - v[-1] > 86400]: _hits.pop(k, None)
        return True

def clean(path, body):
    """Return the request to send to Ollama, or raise ValueError with a reason the app can show."""
    if path == '/api/tags': return None
    if not isinstance(body, dict): raise ValueError('bad request')
    if not model_ok(body.get('model')): raise ValueError('model not allowed on this server')
    out = {'model': body['model'], 'stream': False}
    if path == '/api/embed':
        inp = body.get('input')
        if isinstance(inp, str): inp = [inp]
        if not isinstance(inp, list) or not inp or len(inp) > 32 or not all(isinstance(x, str) and len(x) <= 4000 for x in inp): raise ValueError('bad embedding request')
        out['input'] = inp; return out
    msgs = body.get('messages')
    if not isinstance(msgs, list) or not 1 <= len(msgs) <= 20: raise ValueError('bad chat request')
    keep = []
    for m in msgs:
        if not isinstance(m, dict) or m.get('role') not in ('system', 'user', 'assistant') or not isinstance(m.get('content', ''), str): raise ValueError('bad message')
        x = {'role': m['role'], 'content': m['content'][:40000]}
        imgs = m.get('images')
        if imgs:
            if not isinstance(imgs, list) or len(imgs) > 3 or not all(isinstance(i, str) for i in imgs): raise ValueError('bad photo')
            x['images'] = imgs
        keep.append(x)
    out['messages'] = keep
    out['stream'] = body.get('stream') is True               # v1.2: the answer is sent word by word (keeps phone connections alive)
    o = body.get('options') if isinstance(body.get('options'), dict) else {}
    out['options'] = {'temperature': min(1.0, max(0.0, float(o.get('temperature', 0.2)))), 'num_predict': min(MAX_TOKENS, max(16, int(o.get('num_predict', 800))))}
    return out

class H(BaseHTTPRequestHandler):
    server_version = 'RobotikAI/1.3'; sys_version = ''
    def log_message(self, *a): pass                              # no request lines, no content in logs
    def ip(self): return (self.headers.get('X-Forwarded-For') or self.client_address[0]).split(',')[-1].strip()   # the last one is written by our own web server; the others can be typed by anybody
    def origin(self):
        o = (self.headers.get('Origin') or '').rstrip('/')
        return o if o in ORIGINS else None
    def send(self, code, obj, origin=None):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b)))
        self.send_header('Cache-Control', 'no-store'); self.send_header('X-Content-Type-Options', 'nosniff')
        if origin: self.send_header('Access-Control-Allow-Origin', origin); self.send_header('Vary', 'Origin')
        self.end_headers(); self.wfile.write(b)
    def refuse(self, code, msg, origin=None):
        with _lock: _stats['refused'] += 1
        self.send(code, {'error': msg}, origin)
    def do_OPTIONS(self):
        o = self.origin()
        if not o or self.path not in PATHS: return self.refuse(403, 'not allowed')
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', o); self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST'); self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Robotik-App, X-Robotik-Code, Authorization')
        self.send_header('Access-Control-Max-Age', '600'); self.end_headers()
    def do_GET(self):
        if self.path == '/health':
            with _lock: s = dict(_stats)
            return self.send(200, {'ok': True, 'counts': s})
        self.handle_api('GET')
    def do_POST(self): self.handle_api('POST')
    def handle_api(self, method):
        o = self.origin()
        if self.path not in PATHS: return self.refuse(404, 'not found', o)
        if not o: return self.refuse(403, 'this server only answers the Robotik apps')
        if (method == 'GET') != (self.path == '/api/tags'): return self.refuse(405, 'method not allowed', o)
        if not allow('bad:' + self.ip(), BAD_PER_MIN, 100000, count=False): return self.refuse(429, 'too many failed sign-ins from this network — try again in a minute', o)
        if self.path == '/tech': return self.handle_tech(o)
        acct = account(self.headers.get('Authorization') or '')
        if not acct:
            allow('bad:' + self.ip(), BAD_PER_MIN, 100000)            # count the failure
            with _lock: _stats['unauthorised'] += 1
            return self.send(401, {'error': 'sign in to your Robotik account to use the online AI'}, o)
        if method == 'POST' and not allow(self.ip()): return self.refuse(429, 'too many questions from this network — try again in a minute', o)
        body = None
        if method == 'POST':
            n = int(self.headers.get('Content-Length') or 0)
            if n <= 0 or n > MAX_BODY: return self.refuse(413, 'request too large', o)
            try: body = clean(self.path, json.loads(self.rfile.read(n)))
            except (ValueError, TypeError, json.JSONDecodeError) as e: return self.refuse(400, str(e) if isinstance(e, ValueError) and not isinstance(e, json.JSONDecodeError) else 'bad request', o)
        # an account's quota is only charged for valid requests (invalid ones are still counted against the network address)
        if method == 'POST' and acct != 'anonymous' and not allow('acct:' + acct, USER_MIN, USER_DAY): return self.refuse(429, 'you have reached your AI limit for now — try again later', o)
        if method == 'POST' and acct != 'anonymous' and not allow('proj:' + acct.split(':', 1)[0], 100000, PROJECT_DAY): return self.refuse(429, 'your company has reached its AI limit for today — try again tomorrow', o)
        if not BUSY.acquire(timeout=60):
            with _lock: _stats['busy'] += 1
            return self.send(503, {'error': 'the AI server is busy — try again shortly'}, o)
        if self.path == '/api/chat' and body.get('stream'):
            try: return self.stream_chat(body, o)
            finally: BUSY.release()
        try:
            req = urllib.request.Request(UPSTREAM + self.path, data=json.dumps(body).encode() if body is not None else None, method=method, headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r: data = json.loads(r.read())
            if self.path == '/api/tags': data = {'models': [{'name': m.get('name')} for m in data.get('models', []) if model_ok(m.get('name'))]}
            elif self.path == '/api/chat': data = {'message': {'role': 'assistant', 'content': str((data.get('message') or {}).get('content', ''))[:MAX_ANSWER]}}
            else: data = {'embeddings': data.get('embeddings', [])}
            with _lock: _stats['ok'] += 1
            self.send(200, data, o)
        except urllib.error.HTTPError as e:
            with _lock: _stats['errors'] += 1
            self.send(404 if e.code == 404 else 502, {'error': 'model not installed on the server' if e.code == 404 else 'the AI could not answer'}, o)
        except Exception:
            with _lock: _stats['errors'] += 1
            self.send(502, {'error': 'the AI could not answer'}, o)
        finally: BUSY.release()

    def handle_tech(self, o):
        auth, code = self.headers.get('Authorization') or '', (self.headers.get('X-Robotik-Code') or '').strip().upper()
        try:
            w = None; acct = account(auth) if auth else None
            if acct:
                uid = acct.rsplit(':', 1)[1]
                with _lock: proj = _tok[hashlib.sha256(auth[7:].strip().encode()).hexdigest()][2]
                w = tech.who_account(proj, PROJECTS[proj], uid, auth[7:].strip())
            elif code: w = tech.who_code(code)
            if not w:
                allow('bad:' + self.ip(), BAD_PER_MIN, 100000)
                with _lock: _stats['unauthorised'] += 1
                return self.send(401, {'error': 'Sign in, or use a garage code that Robotik Fix has approved.'}, o)
            n = int(self.headers.get('Content-Length') or 0)
            if n <= 0 or n > MAX_BODY: return self.refuse(413, 'That is too large to send.', o)
            try: b = json.loads(self.rfile.read(n))
            except ValueError: return self.refuse(400, 'bad request', o)
            if not isinstance(b, dict) or not isinstance(b.get('a'), str): return self.refuse(400, 'bad request', o)
            me = w['org'] + ':' + w['user']
            if w['role'] == 'code' and b['a'] not in TECH_CODE: return self.refuse(403, 'Sign in to a workshop account to do this.', o)
            if not allow('tech:' + me, TECH_MIN * 2 if b['a'].startswith('doc_p') else TECH_MIN, TECH_DAY): return self.refuse(429, 'Too many searches. Wait a minute and try again.', o)
            if b['a'] in TECH_AI and not allow('acct:' + (acct or me), USER_MIN, USER_DAY if acct else min(USER_DAY, 25)): return self.refuse(429, 'You have reached your AI limit for now. Search still works.', o)
            if b['a'] in TECH_AI and not allow('proj:' + (acct.rsplit(':', 1)[0] if acct else 'codes'), 100000, PROJECT_DAY): return self.refuse(429, 'The AI limit for today is reached. Search still works.', o)
            out = self.patient(w, b, o) if b['a'] in TECH_AI else TECH.run(w, b)
            with _lock: _stats['ok'] += 1
            if out is not None: self.send(200, out, o)
        except tech.Refuse as e:
            with _lock: _stats['refused' if e.code < 500 else 'errors'] += 1
            self.send(e.code, {'error': str(e)}, o)
        except (TypeError, ValueError, KeyError, AttributeError): self.refuse(400, 'bad request', o)
        except (BrokenPipeError, ConnectionResetError): pass

    def patient(self, w, b, o):
        """A slow AI answer. Networks in between (Cloudflare: about 2 minutes) hang up on a silent line, so after SLOW_AFTER seconds
        the reply is started and blanks are sent while the AI works. Blanks before JSON mean nothing to the app."""
        box = {}
        def work():
            try: box['out'] = TECH.run(w, b)
            except BaseException as e: box['err'] = e
        t = threading.Thread(target=work, daemon=True); t.start(); t.join(SLOW_AFTER)
        if not t.is_alive():
            if 'err' in box: raise box['err']
            return box['out']
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('X-Accel-Buffering', 'no'); self.send_header('Connection', 'close')
        if o: self.send_header('Access-Control-Allow-Origin', o); self.send_header('Vary', 'Origin')
        self.end_headers(); self.close_connection = True
        while t.is_alive(): self.wfile.write(b' '); self.wfile.flush(); t.join(10)
        e = box.get('err'); self.wfile.write(json.dumps(box['out'] if 'out' in box else {'error': str(e) if isinstance(e, tech.Refuse) else 'the AI could not answer', 'hits': [], 'ai_off': True}).encode()); self.wfile.flush()
        return None

    def stream_chat(self, body, o):
        """Pass Ollama's answer on word by word as NDJSON lines {"message":{"content":…},"done":…}.
        A {"ping":1} line every 8 s while the AI is still thinking keeps mobile connections from timing out.
        Nothing is logged or stored; the answer is still capped at MAX_ANSWER_CHARS."""
        q, hold = queue.Queue(), {}
        def pump():
            try:
                req = urllib.request.Request(UPSTREAM + '/api/chat', data=json.dumps(body).encode(), method='POST', headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                    hold['r'] = r
                    for line in r:
                        q.put(('line', line))
                q.put(('end', None))
            except urllib.error.HTTPError as e: q.put(('http', e.code))
            except Exception: q.put(('fail', None))
        threading.Thread(target=pump, daemon=True).start()
        self.send_response(200); self.send_header('Content-Type', 'application/x-ndjson'); self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('X-Accel-Buffering', 'no'); self.send_header('Connection', 'close')
        if o: self.send_header('Access-Control-Allow-Origin', o); self.send_header('Vary', 'Origin')
        self.end_headers()
        def out(obj):
            self.wfile.write((json.dumps(obj) + '\n').encode()); self.wfile.flush()
        total, ok = 0, False
        try:
            while True:
                try: kind, val = q.get(timeout=8)
                except queue.Empty: out({'ping': 1}); continue
                if kind == 'line':
                    try: d = json.loads(val)
                    except Exception: continue
                    t = str((d.get('message') or {}).get('content', ''))
                    if t:
                        t = t[:max(0, MAX_ANSWER - total)]; total += len(t)
                        if t: out({'message': {'role': 'assistant', 'content': t}, 'done': False})
                    if d.get('done') or total >= MAX_ANSWER: out({'done': True}); ok = True; break
                elif kind == 'end': out({'done': True}); ok = True; break
                elif kind == 'http': out({'error': 'model not installed on the server' if val == 404 else 'the AI could not answer'}); break
                else: out({'error': 'the AI could not answer'}); break
        except (BrokenPipeError, ConnectionResetError):            # the phone closed the connection (Stop or left the page)
            try: hold['r'].close()                              # tells Ollama to stop writing
            except Exception: pass
        with _lock: _stats['ok' if ok else 'errors'] += 1
        self.close_connection = True

if __name__ == '__main__':
    port = int(os.environ.get('PORT', '8090'))
    host = '127.0.0.1' if AUTH_MODE == 'none' else '0.0.0.0'
    if AUTH_MODE != 'none' and not PROJECTS: raise SystemExit('Set SUPABASE_PROJECTS (url=anon-key;…) or AUTH_MODE=none for testing.')
    if AUTH_MODE == 'none' and os.environ.get('ALLOW_INSECURE_TEST') != '1': raise SystemExit('AUTH_MODE=none is for local tests only: set ALLOW_INSECURE_TEST=1 as well (never in production).')
    if AUTH_MODE not in ('supabase', 'none'): raise SystemExit('AUTH_MODE must be supabase.')
    if TECH: threading.Thread(target=TECH.background, daemon=True).start()
    print('Robotik AI gateway 1.3 (Technical Centre ' + ('on' if TECH else 'off') + ') on :%d → %s · origins %s · models %s · sign-in %s (%d project(s))' % (port, UPSTREAM, ','.join(sorted(ORIGINS)), ','.join(sorted(MODELS)), AUTH_MODE, len(PROJECTS)), flush=True)
    ThreadingHTTPServer((host, port), H).serve_forever()
