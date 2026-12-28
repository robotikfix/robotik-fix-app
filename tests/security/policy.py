#!/usr/bin/env python3
"""Writes into each page's Content-Security-Policy the fingerprint of every script the page itself contains, so the browser runs those and nothing else.
Run after editing a script inside a page: python3 tests/security/policy.py   (check.py fails when this was forgotten)"""
import base64, hashlib, os, re, subprocess, sys
ROOT = subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], text=True).strip()
META = re.compile(r'(http-equiv="Content-Security-Policy" content=")([^"]*)(")')
def pages(): return [f for f in subprocess.check_output(['git', '-C', ROOT, 'ls-files', '--cached', '--others', '--exclude-standard', '*.html'], text=True).split('\n') if f and not f.startswith(('tests/', 'marketing/', 'docs/', 'ecosystem/'))]
def right(t):
    body = [m[2] for m in re.finditer(r'<script\b([^>]*)>(.*?)</script>', t, re.S) if ' src=' not in m[1] and 'json' not in m[1]]
    marks = sorted({"'sha256-" + base64.b64encode(hashlib.sha256(b.encode()).digest()).decode() + "'" for b in body})
    def f(m):
        d = [x.strip() for x in m[2].split(';')]
        for i, x in enumerate(d):
            if x.startswith('script-src'): d[i] = ' '.join([w for w in x.split() if w != "'unsafe-inline'" and not w.startswith("'sha256-")] + marks)
        return m[1] + '; '.join(d) + m[3]
    return META.sub(f, t, count=1)
if __name__ == '__main__':
    n = 0
    for f in pages():
        p = os.path.join(ROOT, f); t = open(p, encoding='utf8', newline='').read(); r = right(t)
        if r != t: open(p, 'w', encoding='utf8', newline='').write(r); n += 1
    print('pages updated:', n)
