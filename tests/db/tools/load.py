# 1,500 simulated phones against the real database rules, through 10 shared connections (the number the server's API uses by default)
import asyncio,psycopg,random,json,time,sys,uuid,collections
from psycopg_pool import AsyncConnectionPool
USERS=1500; SECS=int(sys.argv[2]); OUT=sys.argv[3]; U=sys.argv[4]; random.seed(7)
stat=collections.defaultdict(list); err=collections.Counter(); errs={}; t0=time.time(); stop=t0+SECS
u=lambda i:'00000000-0000-0000-0000-00000000000%d'%i
class B(Exception): pass
async def call(pool,name,role,uid,ip,sql,a=()):
    s=time.perf_counter()
    try:
        async with pool.connection(timeout=30) as c:
            async with c.transaction():
                await c.execute(f"set local role {role}"); await c.execute("select set_config('request.uid',%s,true),set_config('request.headers',%s,true)",(uid,json.dumps({'x-forwarded-for':ip})))
                r=await c.execute(sql,a); r=await r.fetchone() if r.description else None
    except Exception as e: err[name]+=1; errs.setdefault(name+': '+str(e).split('\n')[0][:120],0); errs[name+': '+str(e).split('\n')[0][:120]]+=1; return None
    stat[name].append((time.time()-t0,(time.perf_counter()-s)*1000)); return r[0] if r else None
async def user(pool,n):
    ip='41.%d.%d.%d'%(58+n%3,n//250,1+n%250); await asyncio.sleep(random.random()*20); k=n%10; code='RF-C%010d'%(1+n)
    since='2026-12-27 12:00'
    while time.time()<stop:
        if k<4:  # workshop and head-office phones: check for changes every 20 s
            uid=u(random.choice([1,2,3,5])); await call(pool,'phone checks for changes','authenticated',uid,ip,"select coalesce(json_agg(x),'[]') from (select id,kind,data,deleted,updated_at from rf_records where kind<>'photo' and updated_at>%s order by updated_at,id limit 1000) x",(since,))
            z=random.random()
            if z<.10: await call(pool,'save a record','authenticated',uid,ip,"insert into rf_records(id,kind,data) values(%s,'appt',%s) on conflict (id) do update set data=excluded.data",('L%d'%random.randrange(4000),json.dumps({'date':'2026-12-28','n':n,'branch':'main'})))
            elif z<.15: await call(pool,'partner orders list','authenticated',u(1),ip,"select coalesce(json_agg(x),'[]') from (select id,garage,data,status from rf_partner_orders order by created_at desc limit 300) x")
            elif z<.17: await call(pool,'change log','authenticated',u(1),ip,"select coalesce(json_agg(x),'[]') from (select hid,at,new_data->>'docNo' d from rf_history where kind='customer' order by at desc limit 300) x")
        elif k<7: await call(pool,'fleet app feed','anon','',ip,'select rf_fleet_feed(%s)',(code,))
        elif k<8: await call(pool,'garage order tracking','anon','',ip,'select rf_partner_track(%s,null,null)',(code,))
        elif k<9: await call(pool,'has my code been approved?','anon','',ip,'select rf_join_status(%s)',(code,))
        else:
            if random.random()<.05: await call(pool,'new sign-up','anon','',ip,"select rf_join_code(%s,%s,%s,'x',%s,null,null,true)",(uuid.uuid4(),random.choice(['garage','fleet']),'Load %d'%random.randrange(10**8),'08%09d'%(10**8*random.choice([0,1])+random.randrange(10**8))))
            else: await call(pool,'customer page (wrong link)','anon','',ip,"select rf_portal_view(%s)",('g%d'%n,))
        await asyncio.sleep(random.uniform(15,25))
def summ(a,b):
    r={}; 
    for k,v in stat.items():
        x=sorted(m for t,m in v if a<=t<b)
        if x: r[k]={'n':len(x),'p50':round(x[len(x)//2],1),'p95':round(x[int(len(x)*.95)],1),'p99':round(x[int(len(x)*.99)],1),'max':round(x[-1])}
    return r
async def watch(adm):
    log=[]
    while time.time()<stop:
        await asyncio.sleep(60); t=time.time()-t0
        q=await (await adm.execute("select pg_database_size(current_database())/1048576, (select count(*) from pg_stat_activity), (select count(*) from pg_stat_activity where wait_event_type='Lock'), (select deadlocks from pg_stat_database where datname=current_database()), (select count(*) from rf_rate)")).fetchone()
        try: rss=sum(int(l.split()[1]) for p in __import__('glob').glob('/proc/[0-9]*/smaps_rollup') if 'postgres' in open(p.replace('smaps_rollup','comm')).read() for l in open(p) if l.startswith('Pss:'))//1024
        except Exception: rss=None
        w=[m for v in stat.values() for tt,m in v if tt>=t-60]; w.sort(); log.append({'min':round(t/60),'requests':len(w),'p95':round(w[int(len(w)*.95)],1) if w else None,'size_mb':int(q[0]),'connections':q[1],'waiting_locks':q[2],'deadlocks':q[3],'db_memory_mb':rss,'errors':sum(err.values())})
        json.dump({'users':USERS,'seconds':round(t),'total':sum(len(v) for v in stat.values()),'errors':sum(err.values()),'error_kinds':errs,'all':summ(0,1e9),'first10':summ(0,600),'last10':summ(max(0,t-600),1e9),'minutes':log},open(OUT,'w'),indent=1)
async def main():
    C=dict(host='/tmp/pg',port=5544,dbname=sys.argv[1]); adm=await psycopg.AsyncConnection.connect(**C,user=U,autocommit=True)
    async with AsyncConnectionPool(kwargs=dict(C,user='authenticator'),min_size=10,max_size=10,open=False) as pool:
        await asyncio.gather(watch(adm),*(user(pool,n) for n in range(USERS)))
asyncio.run(main())
