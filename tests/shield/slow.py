"""A slow AI answer must keep the line open; a quick one and a refusal must look exactly as before. python3 tests/shield/slow.py"""
import importlib.util, io, json, os, sys, time, types
H=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','deploy','ai-server'); sys.path.insert(0,H)
os.environ['SLOW_AFTER']='0.5'; sys.argv=['x']
sp=importlib.util.spec_from_file_location('gw',os.path.join(H,'gateway.py')); g=importlib.util.module_from_spec(sp); sp.loader.exec_module(g)
class F(g.H if hasattr(g,'H') else object):
    def __init__(s): s.wfile=io.BytesIO(); s.sent=[]; s.close_connection=False
    def send_response(s,c): s.sent.append(c)
    def send_header(s,k,v): s.sent.append((k,v))
    def end_headers(s): pass
def run(d,err=None):
    f=F()
    def r(w,b):
        time.sleep(d)
        if err: raise err
        return {'ai':'done'}
    g.TECH=types.SimpleNamespace(run=r); return f,f.patient({}, {'a':'answer'}, 'https://app.robotikfix.com')
f,o=run(0); assert o=={'ai':'done'} and not f.sent
f,o=run(1.2); b=f.wfile.getvalue(); assert o is None and f.sent[0]==200 and b.startswith(b' ') and json.loads(b)=={'ai':'done'}, b
try: run(0,g.tech.Refuse(429,'wait')); raise SystemExit('refusal lost')
except g.tech.Refuse as e: assert e.code==429
f,o=run(1.2,g.tech.Refuse(503,'The photo could not be read now.')); assert json.loads(f.wfile.getvalue())['error']=='The photo could not be read now.'
f,o=run(1.2,ValueError('secret detail')); assert 'secret' not in f.wfile.getvalue().decode()
print('5 passed')
