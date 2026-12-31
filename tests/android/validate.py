#!/usr/bin/env python3
"""SIMLAB Android check for the ROBOTIK Ecosystem apps.

Checks, without network access:
- each Android wrapper in android/<app>/: unique permanent package ID, same ID in build.gradle and twa-manifest.json,
  target API >= the Google Play minimum, versionCode/versionName set and in step, start page present in this repo;
- the Digital Asset Links file in .well-known/assetlinks.json lists every app.robotikfix.com app with every key in
  android/fingerprints.json (the MotaMi file lives in the mygarage repo; checked when that repo is beside this one);
- each web app: manifest fields, icons (192 + 512 + maskable 512, real sizes), start_url inside scope, a service worker.

Writes tests/android/REPORT.md. Exits 1 on any FAIL (WARN does not fail the build).
Run:  python3 tests/android/validate.py [--mygarage ../mygarage]
"""
import json, os, re, struct, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MIN_TARGET_SDK = 36          # Google Play: new apps and updates from 31 Aug 2026
APPS = {                     # android folder: (web folder, host); MotaMi's web app is the mygarage repo
    'motami':          ('@mygarage', 'mygarage.robotikfix.com'),
    'wakafleet':       ('fleet', 'app.robotikfix.com'),
    'aikibridge':      ('partner', 'app.robotikfix.com'),
    'aikipro':         ('garage', 'app.robotikfix.com'),
    'aikibridgesme':   ('sme', 'app.robotikfix.com'),
    'wakafleetglobal': ('fleet-global', 'app.robotikfix.com'),
    'coolkampe':       ('ac', 'app.robotikfix.com'),
}
rows, fails, warns = [], 0, 0

def out(level, app, what):
    global fails, warns
    fails += level == 'FAIL'; warns += level == 'WARN'
    rows.append((level, app, what))

def png_size(p):
    with open(p, 'rb') as f:
        h = f.read(24)
    return struct.unpack('>II', h[16:24]) if h[:8] == b'\x89PNG\r\n\x1a\n' else None

def main():
    mg = None
    if '--mygarage' in sys.argv:
        mg = os.path.abspath(sys.argv[sys.argv.index('--mygarage') + 1])
    elif os.path.isdir(os.path.join(ROOT, '..', 'mygarage')):
        mg = os.path.abspath(os.path.join(ROOT, '..', 'mygarage'))
    fps = json.load(open(os.path.join(ROOT, 'android', 'fingerprints.json')))['sha256']
    links = {}
    for path in [os.path.join(ROOT, '.well-known', 'assetlinks.json')] + ([os.path.join(mg, '.well-known', 'assetlinks.json')] if mg else []):
        if os.path.isfile(path):
            for st in json.load(open(path)):
                t = st.get('target', {})
                if 'delegate_permission/common.handle_all_urls' in st.get('relation', []) and t.get('namespace') == 'android_app':
                    links.setdefault(t['package_name'], set()).update(x.upper() for x in t.get('sha256_cert_fingerprints', []))
    seen = {}
    for app, (web, host) in APPS.items():
        d = os.path.join(ROOT, 'android', app)
        if not os.path.isdir(d):
            out('FAIL', app, 'Android project missing'); continue
        g = open(os.path.join(d, 'app', 'build.gradle')).read()
        tm = json.load(open(os.path.join(d, 'twa-manifest.json')))
        pid = re.search(r'applicationId "([^"]+)"', g).group(1)
        tgt = int(re.search(r'targetSdkVersion (\d+)', g).group(1))
        vc = int(re.search(r'versionCode (\d+)', g).group(1)); vn = re.search(r'versionName "([^"]+)"', g).group(1)
        out('PASS' if pid == tm['packageId'] else 'FAIL', app, f'package ID {pid} (twa-manifest {tm["packageId"]})')
        if pid in seen: out('FAIL', app, f'package ID also used by {seen[pid]}')
        seen[pid] = app
        out('PASS' if re.fullmatch(r'com\.robotikfix\.[a-z][a-z0-9]*', pid) else 'FAIL', app, 'package ID is under com.robotikfix')
        out('PASS' if tgt >= MIN_TARGET_SDK else 'FAIL', app, f'target API {tgt} (Google Play needs {MIN_TARGET_SDK}+)')
        out('PASS' if (vc, vn) == (tm['appVersionCode'], tm.get('appVersion')) else 'FAIL', app, f'version {vn} (code {vc}) matches twa-manifest')
        out('PASS' if tm['host'] == host else 'FAIL', app, f'opens {host}{tm["startUrl"]}')
        if host == 'app.robotikfix.com':
            page = tm['startUrl'].lstrip('/'); page = page + 'index.html' if page.endswith('/') or not page else page
            out('PASS' if os.path.isfile(os.path.join(ROOT, page)) else 'FAIL', app, f'start page {page} is in this repo')
        got = links.get(pid, set())
        missing = [f for f in fps if f.upper() not in got]
        if not got and host != 'app.robotikfix.com' and not mg:
            out('WARN', app, 'links file is in the mygarage repo (not beside this one, not checked)')
        else:
            out('PASS' if not missing else 'FAIL', app, 'links file lists this app with every signing key' + (f' (missing {len(missing)})' if missing else ''))
        # the web app
        wd = os.path.join(mg, '') if web == '@mygarage' else os.path.join(ROOT, web)
        if web == '@mygarage' and not mg:
            out('WARN', app, 'web app (mygarage repo) not beside this one, not checked'); continue
        mf = os.path.join(wd, 'manifest.webmanifest')
        if not os.path.isfile(mf):
            out('FAIL', app, 'web manifest missing'); continue
        m = json.load(open(mf))
        for k in ('name', 'short_name', 'start_url', 'scope', 'display', 'theme_color', 'background_color', 'id'):
            out('PASS' if m.get(k) else 'FAIL', app, f'manifest has {k}')
        out('PASS' if m.get('display') in ('standalone', 'fullscreen', 'minimal-ui') else 'FAIL', app, f'display {m.get("display")}')
        if len(m.get('short_name', '')) > 12: out('WARN', app, f'short name "{m["short_name"]}" may be cut on phone home screens')
        if m.get('scope', './') == './' and not m.get('start_url', './').startswith('./'): out('FAIL', app, 'start_url outside scope')
        sizes = {}
        for ic in m.get('icons', []):
            p = os.path.join(wd, ic['src'])
            sz = png_size(p) if os.path.isfile(p) else None
            if not sz: out('FAIL', app, f'icon {ic["src"]} missing or not PNG'); continue
            if f'{sz[0]}x{sz[1]}' != ic.get('sizes'): out('FAIL', app, f'icon {ic["src"]} is {sz[0]}x{sz[1]}, manifest says {ic.get("sizes")}')
            for pu in ic.get('purpose', 'any').split(): sizes.setdefault(pu, set()).add(sz[0])
        out('PASS' if {192, 512} <= sizes.get('any', set()) else 'FAIL', app, 'icons 192 and 512 px')
        out('PASS' if 512 in sizes.get('maskable', set()) else 'FAIL', app, 'maskable icon 512 px (Android adaptive icon)')
        if 'monochrome' not in sizes: out('WARN', app, 'no monochrome icon (Android 13+ themed icons fall back to the normal one)')
        idx = os.path.join(wd, 'index.html')
        html = open(idx, encoding='utf8', errors='ignore').read() if os.path.isfile(idx) else ''
        js = ''.join(open(os.path.join(dp, f), encoding='utf8', errors='ignore').read() for dp, _, fs in os.walk(wd) for f in fs
                     if f.endswith('.js') and 'node_modules' not in dp and 'simlab' not in dp and '/tests' not in dp)[:3_000_000]
        out('PASS' if 'serviceWorker' in html + js else 'FAIL', app, 'registers a service worker (offline start)')
        out('PASS' if 'rel="manifest"' in html or "rel='manifest'" in html else 'FAIL', app, 'index.html links the manifest')
    # the report
    lines = ['# SIMLAB Android check', '', f'{fails} fail, {warns} warn, {sum(r[0] == "PASS" for r in rows)} pass', '',
             '| Result | App | Check |', '| --- | --- | --- |'] + [f'| {r[0]} | {r[1]} | {r[2]} |' for r in rows]
    open(os.path.join(ROOT, 'tests', 'android', 'REPORT.md'), 'w').write('\n'.join(lines) + '\n')
    for r in rows:
        if r[0] != 'PASS': print(*r, sep='  ')
    print(f'SIMLAB Android: {fails} fail, {warns} warn, {sum(r[0] == "PASS" for r in rows)} pass')
    sys.exit(1 if fails else 0)

main()
