#!/usr/bin/env python3
# (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE.
"""Robotik AI gateway — the only door to Ollama on the VPS.

Ollama has no sign-in of its own, so it is never exposed directly. This small gateway (Python standard library only):
  • answers only the Robotik apps' web address(es) (browser Origin check + CORS);
  • passes on only /api/chat, /api/embed and /api/tags, only for the approved models, never streaming;
  • refuses big requests (photos are shrunk by the apps first) and limits each address per minute and per day;
  • never writes questions, records, photos or answers to disk or to the log — only counts.
Caddy in front of it provides HTTPS. Settings come from environment variables (see .env.example)."""
import json, os, time, threading, urllib.request, urllib.error
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

UPSTREAM = os.environ.get('OLLAMA_URL', 'http://ollama:11434').rstrip('/')
ORIGINS = {o.strip().rstrip('/') for o in os.environ.get('ALLOWED_ORIGINS', 'https://robotikfix.github.io').split(',') if o.strip()}
MODELS = {m.strip() for m in os.environ.get('ALLOWED_MODELS', 'phi4-mini,qwen2.5vl:7b,nomic-embed-text').split(',') if m.strip()}
MAX_BODY = int(os.environ.get('MAX_BODY_BYTES', str(6 * 1024 * 1024)))
PER_MIN = int(os.environ.get('LIMIT_PER_MINUTE', '20'))
PER_DAY = int(os.environ.get('LIMIT_PER_DAY', '400'))
MAX_TOKENS = int(os.environ.get('MAX_TOKENS', '900'))
TIMEOUT = int(os.environ.get('UPSTREAM_TIMEOUT', '300'))
BUSY = threading.BoundedSemaphore(int(os.environ.get('MAX_PARALLEL', '2')))   # a CPU server answers a few at a time
PATHS = {'/api/chat', '/api/embed', '/api/tags'}
_lock, _hits, _stats = threading.Lock(), {}, {'ok': 0, 'refused': 0, 'busy': 0, 'errors': 0}

def model_ok(m):
    m = str(m or '')
    return m in MODELS or (m.endswith(':latest') and m[:-7] in MODELS)

def allow(ip):
    now = time.time()
    with _lock:
        h = [t for t in _hits.get(ip, []) if now - t < 86400]
        if len(h) >= PER_DAY or sum(1 for t in h if now - t < 60) >= PER_MIN:
            _hits[ip] = h; return False
        h.append(now); _hits[ip] = h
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
    o = body.get('options') if isinstance(body.get('options'), dict) else {}
    out['options'] = {'temperature': min(1.0, max(0.0, float(o.get('temperature', 0.2)))), 'num_predict': min(MAX_TOKENS, max(16, int(o.get('num_predict', 800))))}
    return out

class H(BaseHTTPRequestHandler):
    server_version = 'RobotikAI/1.0'; sys_version = ''
    def log_message(self, *a): pass                              # no request lines, no content in logs
    def ip(self): return (self.headers.get('X-Forwarded-For') or self.client_address[0]).split(',')[0].strip()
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
        self.send_header('Access-Control-Allow-Methods', 'GET, POST'); self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Robotik-App')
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
        if method == 'POST' and not allow(self.ip()): return self.refuse(429, 'too many questions — try again in a minute', o)
        body = None
        if method == 'POST':
            n = int(self.headers.get('Content-Length') or 0)
            if n <= 0 or n > MAX_BODY: return self.refuse(413, 'request too large', o)
            try: body = clean(self.path, json.loads(self.rfile.read(n)))
            except (ValueError, TypeError, json.JSONDecodeError) as e: return self.refuse(400, str(e) if isinstance(e, ValueError) and not isinstance(e, json.JSONDecodeError) else 'bad request', o)
        if not BUSY.acquire(timeout=60):
            with _lock: _stats['busy'] += 1
            return self.send(503, {'error': 'the AI server is busy — try again shortly'}, o)
        try:
            req = urllib.request.Request(UPSTREAM + self.path, data=json.dumps(body).encode() if body is not None else None, method=method, headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r: data = json.loads(r.read())
            if self.path == '/api/tags': data = {'models': [{'name': m.get('name')} for m in data.get('models', []) if model_ok(m.get('name'))]}
            elif self.path == '/api/chat': data = {'message': {'role': 'assistant', 'content': (data.get('message') or {}).get('content', '')}}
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

if __name__ == '__main__':
    port = int(os.environ.get('PORT', '8090'))
    print('Robotik AI gateway on :%d → %s · origins %s · models %s' % (port, UPSTREAM, ','.join(sorted(ORIGINS)), ','.join(sorted(MODELS))), flush=True)
    ThreadingHTTPServer(('0.0.0.0', port), H).serve_forever()
