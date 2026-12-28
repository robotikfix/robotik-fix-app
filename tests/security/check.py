#!/usr/bin/env python3
"""Robotik security checks. python3 tests/security/check.py secrets | files | libraries
secrets   : no private key, live payment key or server key in any tracked file (public browser keys are allowed)
files     : no build leftovers, every page has a Content-Security-Policy, no eval
libraries : the libraries shipped in the apps have no known vulnerability (npm advisory database; needs internet)
Never prints a secret: only the file, the line and the kind."""
import base64, json, os, re, subprocess, sys, urllib.request
ROOT = subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], text=True).strip(); HERE = os.path.dirname(os.path.abspath(__file__))
FILES = [f for f in subprocess.check_output(['git', '-C', ROOT, 'ls-files'], text=True).split('\n') if f and os.path.isfile(os.path.join(ROOT, f))]
KINDS = {'private key': r'-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*[A-Za-z0-9+/]{20}', 'Paystack or Stripe live key': r'\bsk_live_[A-Za-z0-9]{16,}', 'Flutterwave live key': r'\bFLWSECK-[A-Za-z0-9]{16,}',
  'Supabase server key': r'\bsb_secret_[A-Za-z0-9_-]{20,}', 'Brevo key': r'\bxkeysib-[a-f0-9]{32,}', 'GitHub token': r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})', 'AWS key': r'\bAKIA[0-9A-Z]{16}\b',
  'Google key': r'\bAIza[0-9A-Za-z_-]{35}\b', 'AI provider key': r'\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}', 'Slack token': r'\bxox[abpr]-[A-Za-z0-9-]{20,}'}
def text(f):
    try: return open(os.path.join(ROOT, f), encoding='utf8').read()
    except (UnicodeDecodeError, OSError): return None
def secrets():
    bad = []
    for f in FILES:
        t = text(f)
        if t is None: continue
        for k, rx in KINDS.items(): bad += [(f, t.count('\n', 0, m.start()) + 1, k) for m in re.finditer(rx, t) if 'abcdefgh' not in m[0].lower()]   # keys spelled abcdefgh… are the made-up ones in the tests
        for m in re.finditer(r'\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{20,}', t):   # a Supabase key: "anon" is public by design, "service_role" never is
            try: role = json.loads(base64.urlsafe_b64decode(m[1] + '=' * (-len(m[1]) % 4))).get('role')
            except ValueError: continue
            if role in ('service_role', 'supabase_admin'): bad.append((f, t.count('\n', 0, m.start()) + 1, 'database server key'))
        if re.search(r'(^|/)\.env(\.(?!example|sample)[^/]*)?$', f): bad.append((f, 1, 'settings file with secrets'))
    return bad
PAGES_WITHOUT_POLICY = ('ecosystem/', 'docs/', 'marketing/', 'tests/', 'simlab/')   # plain reading pages: no sign-in and no records
def files():
    bad = [(f, 1, 'build leftover') for f in FILES if re.search(r'(^|/)(__pycache__|node_modules)/|\.pyc$|\.(pem|key|p12)$', f)]
    for f in FILES:
        if f.endswith('.html') and not f.startswith(PAGES_WITHOUT_POLICY):
            t = text(f) or ''
            if 'Content-Security-Policy' not in t: bad.append((f, 1, 'page has no Content-Security-Policy'))
            elif re.search(r"Content-Security-Policy[^>]*'unsafe-eval'", t): bad.append((f, 1, 'policy allows eval'))
    import policy
    for f in policy.pages():   # 11.12: no page may allow scripts in general, and each page's list must match the scripts it contains
        t = text(f) or ''; m = policy.META.search(t)
        if m and re.search(r"script-src[^;]*'unsafe-(inline|hashes)'", m[2]): bad.append((f, 1, 'policy allows any script written into the page'))
        elif m and policy.right(t) != t: bad.append((f, 1, 'a script in the page was changed: run python3 tests/security/policy.py'))
    now = re.search(r'app/rf-ops\.[0-9a-f]+\.js', text('index.html') or '')   # the older copy of the app code is only for phones that have not updated yet
    for f in FILES:
        if (f.startswith('app/rf-ops.') and now and f != now[0]) or f.endswith('sw.js'): continue   # sw.js: its offline page has no policy and one Try again button
        if f.endswith(('.html', '.js')) and not f.startswith(('tests/', 'marketing/', 'docs/', 'app/pdfjs', 'app/html2pdf')):
            t = text(f) or ''
            for m in re.finditer(r'<[a-zA-Z][^<>\n]{0,300}\son(?:click|change|input|submit|error|load|toggle)=["\'\\]', t): bad.append((f, t.count('\n', 0, m.start()) + 1, 'button code written into the page: use data-onclick and app/rf-wire.js'))
    old = [f for f in FILES if re.match(r'app/rf-ops\.[0-9a-f]+\.js$', f)]
    if len(old) > 2: bad.append(('app/', 1, 'more than one older copy of the app code'))
    return bad
def libraries():
    L = json.load(open(os.path.join(HERE, 'libraries.json'))); names = list(L['npm'].items()); bad = []
    q = json.dumps({n: [v['version']] for n, v in names}).encode()
    r = json.load(urllib.request.urlopen(urllib.request.Request('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', q, {'Content-Type': 'application/json'}), timeout=60))
    for n, v in names:
        for i in r.get(n, []):
            k = i['url'].rsplit('/', 1)[-1]
            if k in L['accepted']: print('accepted:', n, k, '-', L['accepted'][k]); continue
            bad.append((v['file'], 1, f"{n} {v['version']}: {i['severity']} vulnerability, {i['title'][:90]} {i['url']}"))
    for n, v in names:
        if not os.path.isfile(os.path.join(ROOT, v['file'])): bad.append((v['file'], 1, 'listed library file is missing'))
        elif v['version'] not in (text(v['file']) or ''): bad.append((v['file'], 1, f"{n}: the list says {v['version']} but the file does not"))
    return bad
if __name__ == '__main__':
    jobs = {'secrets': secrets, 'files': files, 'libraries': libraries}; want = sys.argv[1:] or list(jobs); n = 0
    for w in want:
        b = jobs[w](); n += len(b); print(w + ':', 'OK' if not b else '')
        for f, l, k in b: print(f'  ✗ {f}:{l} {k}')
    sys.exit(1 if n else 0)
