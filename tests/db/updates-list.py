# The list of database updates must match the files: same fingerprints, same list inside robotik-migrate.sh, and an undo file where one is named.
import hashlib, os, sys
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../deploy/server/'); sha = lambda f: hashlib.sha256(open(D + f, 'rb').read()).hexdigest()
L = [l.strip() for l in open(D + 'MIGRATIONS.txt', encoding='utf8') if l.strip() and not l.startswith('#')]; M = open(D + 'robotik-migrate.sh', encoding='utf8').read().split('\n'); bad = []
for l in L:
    n, db, f, h, u, uh, rel = l.split('|')
    if sha(f) != h: bad.append(f + ': the file was changed after it was released')
    if u != '-' and sha(u) != uh: bad.append(u + ': the undo file was changed')
    if l not in M: bad.append(n + ' ' + f + ': missing or different in robotik-migrate.sh')
    if int(n) >= 6 and u == '-': bad.append(f + ': has no undo file')
if [l.split('|')[0] for l in L] != ['%02d' % (i + 1) for i in range(len(L))]: bad.append('the numbers are not in order')
for b in bad: print('::error title=database updates::' + b)
print('✗ updates list' if bad else '✓ updates list (%d updates, fingerprints match)' % len(L)); sys.exit(bool(bad))
