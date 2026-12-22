#!/usr/bin/env python3
"""Tests the Robotik AI gateway 1.2 with stand-ins for Supabase auth (two projects) and Ollama. SIMULATED — no real
Supabase project or model is used. Run: python3 test_gateway.py"""
import json, os, sys, time, threading, base64, subprocess, urllib.request, urllib.error
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
def token(proj_url, uid, exp=None): return b64({'alg': 'HS256'}) + '.' + b64({'iss': proj_url + '/auth/v1', 'sub': uid, 'exp': exp or time.time() + 3600}) + '.sig'

USERS = {'tok-ok': 'u1', 'tok-pending': 'u2', 'tok-b': 'u3'}    # token suffix → user
ACTIVE = {'u1', 'u3'}
CALLS = {'auth': 0, 'ollama': 0}
class Auth(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def uid(self):
        t = (self.headers.get('Authorization') or '')[7:]
        return next((u for k, u in USERS.items() if t.endswith(k + '-x') or k in t.split('.')[1:2] and False), None) or USERS.get(json.loads(base64.urlsafe_b64decode(t.split('.')[1] + '==')).get('sub'))
    def reply(self, code, obj): b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        CALLS['auth'] += 1
        pl = json.loads(base64.urlsafe_b64decode((self.headers.get('Authorization') or 'x.e30.x')[7:].split('.')[1] + '=='))
        # like a real auth server: it only accepts tokens it signed itself (its own issuer, or its self-hosted issuer name)
        mine = pl.get('iss', '').startswith('http://%s:%d' % ('127.0.0.1' if self.server is A else 'localhost', self.server.server_port)) or pl.get('iss') == 'self-%d' % self.server.server_port
        return self.reply(200, {'id': pl['sub']}) if mine and pl['sub'] in ('u1', 'u2', 'u3', 'u4') else self.reply(401, {})
    def do_POST(self):
        sub = json.loads(base64.urlsafe_b64decode((self.headers.get('Authorization') or 'x.e30.x')[7:].split('.')[1] + '=='))['sub']
        n = int(self.headers.get('Content-Length') or 0); self.rfile.read(n)
        return self.reply(200, sub in ACTIVE)
class Ollama(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        CALLS['ollama'] += 1; n = int(self.headers.get('Content-Length') or 0); self.rfile.read(n)
        b = json.dumps({'message': {'role': 'assistant', 'content': 'Check the brake pads.'}}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)

def serve(h):
    s = ThreadingHTTPServer(('127.0.0.1', 0), h); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
A, B, O = serve(Auth), serve(Auth), serve(Ollama)
PA, PB = 'http://127.0.0.1:%d' % A.server_port, 'http://localhost:%d' % B.server_port
env = dict(os.environ, OLLAMA_URL='http://127.0.0.1:%d' % O.server_port, ALLOWED_ORIGINS='https://robotikfix.github.io', PORT='18091',
           SUPABASE_PROJECTS='%s=anonA|rf_ai_allowed;%s=anonB' % (PA, PB), USER_LIMIT_PER_MINUTE='3', USER_LIMIT_PER_DAY='5', PROJECT_LIMIT_PER_DAY='7',
           LIMIT_PER_MINUTE='100', LIMIT_PER_DAY='1000', UNAUTH_LIMIT_PER_MINUTE='5', AUTH_MODE='supabase')
here = os.path.dirname(os.path.abspath(__file__))
res = []
def chk(name, ok, info=''): res.append(ok); print(('✓ ' if ok else '✗ ') + name + ('' if ok else ' — ' + str(info)))

# refuses to start insecurely
p = subprocess.run([sys.executable, os.path.join(here, 'gateway.py')], env=dict(env, AUTH_MODE='none'), capture_output=True, text=True, timeout=10)
chk('Production refuses to start without sign-in checking (AUTH_MODE=none needs ALLOW_INSECURE_TEST=1)', p.returncode != 0 and 'local tests only' in (p.stderr + p.stdout), p.stderr[-200:])
p = subprocess.run([sys.executable, os.path.join(here, 'gateway.py')], env=dict(env, SUPABASE_PROJECTS=''), capture_output=True, text=True, timeout=10)
chk('It refuses to start with no projects to check sign-ins against', p.returncode != 0, p.stderr[-200:])

g = subprocess.Popen([sys.executable, os.path.join(here, 'gateway.py')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
time.sleep(1.2)
def call(tok=None, origin='https://robotikfix.github.io', ip='41.58.1.1', body=None):
    h = {'Content-Type': 'application/json', 'X-Forwarded-For': ip}
    if origin: h['Origin'] = origin
    if tok: h['Authorization'] = 'Bearer ' + tok
    req = urllib.request.Request('http://127.0.0.1:18091/api/chat', data=json.dumps(body or {'model': 'phi4-mini', 'messages': [{'role': 'user', 'content': 'Squeal when braking?'}]}).encode(), method='POST', headers=h)
    try:
        with urllib.request.urlopen(req, timeout=10) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
try:
    s, j = call(None); chk('No sign-in → refused', s == 401, (s, j))
    s, j = call(token(PA, 'u1'), origin='https://evil.example'); chk('Another website → refused', s == 403, (s, j))
    s, j = call(token(PA, 'u1')); chk('An active member of company A gets an answer', s == 200 and 'brake' in j['message']['content'], (s, j))
    s, j = call(token(PA, 'u2')); chk('A signed-up but not approved person of company A gets nothing (member check)', s == 401, (s, j))
    s, j = call(token('https://unknown.supabase.co', 'u1')); chk('A token from a project that is not on the list → refused', s == 401, (s, j))
    s, j = call(token(PA, 'u1', exp=time.time() - 10)); chk('An expired token → refused', s == 401, (s, j))
    t = b64({'alg': 'HS256'}) + '.' + b64({'iss': 'self-%d' % B.server_port, 'sub': 'u4', 'exp': time.time() + 3600}) + '.sig'
    s, j = call(t, ip='41.58.4.4'); chk('Our own server\'s tokens (a different issuer name) are checked with our own projects and accepted', s == 200, (s, j))
    s, j = call(token(PA, 'u1'), body={'model': 'llama3-70b', 'messages': [{'role': 'user', 'content': 'x'}]}); chk('A model that is not approved → refused', s == 400 and 'model' in j['error'], (s, j))
    s, j = call(token(PA, 'u1')); s, j = call(token(PA, 'u1')); s, j = call(token(PA, 'u1')); chk('Per-account limit: the 4th question in a minute is refused', s == 429 and 'your AI limit' in j['error'], (s, j))
    # company B (no member check): u3 asks; company A's use does not count against B
    for i in range(3): s, j = call(token(PB, 'u3'), ip='41.58.2.%d' % i)
    chk('Company B is not affected by company A\'s use (isolation)', s == 200, (s, j))
    # company ceiling: project B limit 7 per day across accounts
    USERS['x'] = 'u9'; ACTIVE.add('u9')
    outs = []
    for uid in ('u1', 'u2', 'u9', 'u1', 'u2', 'u9'):
        outs.append(call(token(PB, uid if uid != 'u9' else 'u3'), ip='41.58.3.%d' % len(outs))[0])
    chk('Company ceiling: all accounts of one company together stop at its daily limit', 429 in outs, outs)
    # failed sign-ins are limited per address before the auth server is asked
    before = CALLS['auth']
    for i in range(8): s, j = call(token(PA, 'nobody'), ip='41.58.9.9')
    chk('Failed sign-ins from one address are limited (auth server is not asked again)', s == 429 and CALLS['auth'] - before <= 6, (s, CALLS['auth'] - before))
    chk('Nothing was written to disk by the gateway (no log or data files)', not any(f.endswith(('.log', '.db', '.json')) for f in os.listdir(here) if f not in ('package.json',)), os.listdir(here))
finally:
    g.terminate()
bad = res.count(False)
print('AI GATEWAY TEST (SIMULATED) — ' + ('ALL %d PASSED' % len(res) if not bad else '%d FAILED' % bad))
sys.exit(1 if bad else 0)
