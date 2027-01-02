# many phones at the same moment: one phone gets one code, one number has one owner. Connection: PGHOST, PGPORT, PGUSER, PGPASSWORD. Exits 1 when a result is wrong.
import psycopg,threading,uuid,collections,sys,json
db=sys.argv[1]; C=dict(dbname=db,autocommit=True); wrong=[]
def run(jobs):
    out=[];b=threading.Barrier(len(jobs))
    def w(a):
        c=psycopg.connect(**C); c.execute("select set_config('request.headers',%s,false)",(json.dumps({'x-forwarded-for':a[-1]}),)); c.execute('set role anon'); b.wait(60)
        try: r=c.execute("select rf_join_code(%s,%s,%s,'x',%s,null,null,true)",a[:-1]).fetchone()[0]; out.append(('ok '+r['code']) if r['ok'] else r['error'])
        except Exception as e: out.append('CRASH '+type(e).__name__)
        c.close()
    t=[threading.Thread(target=w,args=(j,)) for j in jobs]; [x.start() for x in t]; [x.join() for x in t]; return out
bad=0
for k in range(20):
    i=uuid.uuid4(); o=run([(i,'fleet','Twice %d'%k,'0803%07d'%(k+1),'41.58.1.%d'%k)]*12); s=set(o)
    if len(s)!=1 or not o[0].startswith('ok'): bad+=1; ex=collections.Counter(x[:12] for x in o)
print('same phone, 12 requests at once, 20 rounds: wrong rounds',bad, dict(ex) if bad else '')
wrong+=['same phone']*(bad>0)
bad=0
for k in range(20):
    o=run([(uuid.uuid4(),'garage','Dup %d'%k,'0805%07d'%(k+1),'41.59.%d.%d'%(k,n)) for n in range(12)]); n=sum(x.startswith('ok') for x in o); bad+= n!=1
print('12 different phones claim one number: rounds with more or less than one winner',bad)
wrong+=['one number, two owners']*(bad>0)
o=run([(uuid.uuid4(),'garage','Same Name','0807%07d'%n,'41.60.0.%d'%n) for n in range(40)]); c=psycopg.connect(**C); print('40 garages, one name: made',sum(x.startswith('ok') for x in o),'different names',c.execute("select count(distinct lower(garage)) from rf_partner_keys where garage like 'Same Name%'").fetchone()[0])
wrong+=['40 garages']*(sum(x.startswith('ok') for x in o)!=40 or c.execute("select count(distinct lower(garage)) from rf_partner_keys where garage ilike 'same name%'").fetchone()[0]!=40)
o=run([(uuid.uuid4(),'garage','Lim %d'%n,'0809%07d'%n,'9.9.9.9') for n in range(80)]); print('80 at once from one address: made',sum(x.startswith('ok') for x in o),dict(collections.Counter(x[:4] for x in o)))
wrong+=['limit of 60 an hour']*(sum(x.startswith('ok') for x in o)!=60)
o=[]; 
for r in range(2): o+=run([(uuid.uuid4(),'garage','Spoof %d %d'%(r,n),'0701%07d'%(r*100+n),'%d.%d.7.7, 8.8.4.4, 172.18.0.5'%(20+n,r)) for n in range(60)])
print('120 with a made-up first address, same real one: made',sum(x.startswith('ok') for x in o))
wrong+=['limit dodged with a made-up address']*(sum(x.startswith('ok') for x in o)!=60)
print('✗ race: '+', '.join(wrong) if wrong else '✓ race.py (5 checks)'); sys.exit(bool(wrong))
