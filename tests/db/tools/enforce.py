# real PostgreSQL, full HQ structure, the app's own roles: what can each kind of person do?
import psycopg,json,sys
U=sys.argv[2]; adm=psycopg.connect(host='/tmp/pg',port=5544,user=U,dbname=sys.argv[1],autocommit=True); app=psycopg.connect(host='/tmp/pg',port=5544,user='authenticator',dbname=sys.argv[1],autocommit=True)
ok=bad=0
def t(n,v,x=''):
    global ok,bad
    if v: ok+=1; print('PASS',n)
    else: bad+=1; print('FAIL',n,str(x)[:200])
def q(role,uid,sql,a=(),ip='41.58.9.9'):
    try:
        with app.transaction():
            app.execute(f'set local role {role}'); app.execute("select set_config('request.uid',%s,true),set_config('request.headers',%s,true)",(uid or '',json.dumps({'x-forwarded-for':ip})))
            c=app.execute(sql,a); return c.fetchall() if c.description else c.rowcount
    except Exception as e: return 'ERR '+str(e).split('\n')[0]
E=lambda r:isinstance(r,str)
u=lambda i:'00000000-0000-0000-0000-00000000000%d'%i   # 1 admin 2 cashier 3 technician 4 switched-off admin 5 branch admin (main) 6 signed up, not staff
J="select rf_join_code(%s,%s,%s,%s,%s,null,'6-20',true)"
import uuid
A=q('anon','',J,(uuid.uuid4(),'fleet','Enforce Fleet','Bola','08061110001'))[0][0]; c=A['code']; t('stranger gets a waiting code and 4 numbers',A['ok'] and not A['approved'] and len(A['word'])==4,A)
t('status does not give the 4 numbers away',set(q('anon','','select rf_join_status(%s)',(c,))[0][0])=={'ok','approved'})
t('admin cannot approve before the phone is confirmed',E(q('authenticated',u(1),"update rf_partner_keys set verified_at=now() where code=%s",(c,))))
q('authenticated',u(1),"update rf_partner_keys set credit_limit=900000,credit_days=30 where code=%s",(c,)); t('credit for a waiting code stays 0',adm.execute('select credit_limit from rf_partner_keys where code=%s',(c,)).fetchone()[0]==0)
t('no quote to a waiting code',E(q('authenticated',u(1),"insert into rf_partner_quotes(code,data) values(%s,'{}')",(c,))))
t('waiting code cannot share reminders',E(r:=q('anon','',"select rf_fleet_share_due(%s,'[]')",(c,))) or 'error' in str(r),r)
q('anon','',"insert into rf_partner_orders(garage,data,code) values('Somebody Else',%s,%s)",(json.dumps({'service':'fleet','contactPhone':'08061110001','ref':'E1'}),c)); r=adm.execute("select garage,verified from rf_partner_orders where code=%s",(c,)).fetchall(); t('order of a waiting code: own name, not verified',r==[('Enforce Fleet',False)],r)
for i,n in ((3,'technician'),(4,'switched-off admin'),(6,'person who only signed up')):
    r=q('authenticated',u(i),"update rf_partner_keys set phone_verified_at=now(),verified_at=now() where code=%s",(c,)); t(n+' cannot approve',E(r) or r==0,r)
r=q('anon','',"update rf_partner_keys set verified_at=now()"); t('stranger cannot approve',E(r) or r==0,r)
r=q('authenticated',u(1),"update rf_partner_keys set phone_verified_at=now(),verified_at=now(),verified_by='Fake Name' where code=%s",(c,)); k=adm.execute('select verified_by,phone_verified_by,phone_word from rf_partner_keys where code=%s',(c,)).fetchone(); t('admin approves after confirming; the database writes the real name; the 4 numbers are deleted',r==1 and k==('Adm','Adm',None),(r,k))
t('approved: quote allowed',q('authenticated',u(1),"insert into rf_partner_quotes(code,data) values(%s,'{}')",(c,))==1)
q('anon','',"insert into rf_partner_orders(garage,data,code) values('x',%s,%s)",(json.dumps({'service':'fleet','contactPhone':'08061110001','ref':'E2'}),c)); t('approved: order is verified',adm.execute("select verified from rf_partner_orders where data->>'ref'='E2'").fetchone()[0])
q('authenticated',u(1),"update rf_partner_keys set active=false where code=%s",(c,)); f=q('anon','','select rf_fleet_feed(%s)',(c,)); t('suspended: the feed is refused','error' in str(f) or E(f),f)
q('anon','',"insert into rf_partner_orders(garage,data,code) values('x',%s,%s)",(json.dumps({'service':'fleet','contactPhone':'08061110001','ref':'E3'}),c)); r=adm.execute("select verified from rf_partner_orders where data->>'ref'='E3'").fetchone(); t('suspended: an order is not verified',r is None or not r[0],r)
t('suspended: no quote',E(q('authenticated',u(1),"insert into rf_partner_quotes(code,data) values(%s,'{}')",(c,))))
q('authenticated',u(1),"update rf_partner_keys set revoked_at=now() where code=%s",(c,)); t('cancelled for good: cannot be switched on',E(q('authenticated',u(1),"update rf_partner_keys set active=true where code=%s",(c,)))); t('cancelled for good: cannot be un-cancelled',E(q('authenticated',u(1),"update rf_partner_keys set revoked_at=null where code=%s",(c,))))
t('the same number may sign up again after that',q('anon','',J,(uuid.uuid4(),'fleet','Enforce Fleet','Bola','08061110001'))[0][0]['ok'])
# changing the phone needs a new confirmation
B=q('anon','',J,(uuid.uuid4(),'garage','Phone Swap','X','08061110002'))[0][0]['code']; q('authenticated',u(1),"update rf_partner_keys set phone_verified_at=now() where code=%s",(B,)); q('authenticated',u(1),"update rf_partner_keys set phone='2348061119999' where code=%s",(B,)); t('a changed phone number must be confirmed again',adm.execute('select phone_verified_at from rf_partner_keys where code=%s',(B,)).fetchone()[0] is None)
t('two active self-made codes for one number are refused by the database',E(q('authenticated',u(1),"insert into rf_partner_keys(code,garage,kind,joined_self,phone) values('RF-SECONDCODE01','Copy','garage',true,'2348061119999')")))
# who sees what
for role,uid,n in (('anon','','stranger'),('authenticated',u(6),'person who only signed up'),('authenticated',u(4),'switched-off admin')):
    for tb in ('rf_records','rf_partner_keys','rf_partner_orders','rf_history','rf_staff','rf_payment_ledger','rf_portal_links','rf_sme_joins','rf_sme_stats','rf_db_health','rf_licence_sales','fc_erp','rf_portal_codes'):
        r=q(role,uid,f'select 1 from {tb} limit 1'); t(f'{n} reads nothing from {tb}',E(r) or r==[] or (tb=='rf_staff' and uid),r)
n=lambda uid,w='true':q('authenticated',uid,f'select count(*) from rf_records where {w}')[0][0]
t('branch admin sees own branch and shared lists only',n(u(5),"kind='doc' and coalesce(nullif(data->>'branch',''),'main')<>'main'")==0 and n(u(5),"kind='doc'")>0)
r=q('authenticated',u(5),"update rf_records set data=data||'{\"note\":\"x\"}' where kind='doc' and data->>'branch'='b2'"); t("branch admin cannot change another branch's job",E(r) or r==0,r)
t('technician sees no money records',n(u(3),"kind in ('income','expense','customer')")==0)
r=q('authenticated',u(3),"insert into rf_records(id,kind,data) values('zz1','expense','{\"amount\":1}')"); t('technician cannot write money records',E(r),r)
F=[adm.execute("insert into rf_partner_keys(code,garage,kind) values(%s,%s,'fleet') on conflict do nothing",(x,g)) for x,g in (('RF-COMPANYA00001','Company A'),('RF-COMPANYB00001','Company B'))]
for x,g in (('RF-COMPANYA00001','Company A'),('RF-COMPANYB00001','Company B')): q('anon','',"insert into rf_partner_orders(garage,data,code) values(%s,%s,%s)",(g,json.dumps({'service':'fleet','contactPhone':'08061117777','ref':'REF'+x[-6]+g[-1]}),x))
a=json.dumps(q('anon','','select rf_fleet_feed(%s)',('RF-COMPANYA00001',))[0][0]); t('company A sees its own order and never company B',"Company A" in a and 'Company B' not in a and a.count('REF')==1,a)
qb=adm.execute("insert into rf_partner_quotes(code,data) values('RF-COMPANYB00001','{}') returning id").fetchone()[0]; r=q('anon','','select rf_fleet_quote_decide(%s,%s,%s,%s,null)',('RF-COMPANYA00001',qb,'approved','x')); t("company A cannot answer company B's quote",E(r) or 'error' in str(r),r)
r=q('anon','',"select rf_portal_view('guess')"); t('customer page: a guessed link shows nothing',E(r) or 'error' in str(r) ,r)
r=q('anon','',"select rf_db_health_view()"); t('speed report: stranger refused',E(r)); t('speed report: cashier refused',E(q('authenticated',u(2),"select rf_db_health_view()"))); t('speed report: branch admin refused',E(q('authenticated',u(5),"select rf_db_health_view()"))); t('speed report: head office admin allowed',not E(q('authenticated',u(1),"select rf_db_health_view()")))
r=q('authenticated',u(6),"truncate rf_records"); t('nobody can empty a table',E(r))
r=q('authenticated',u(6),"create temp table rf_staff as select %s::uuid user_id, 'admin'::text as role, true active",(u(6),)); r2=q('authenticated',u(6),"select rf_role()"); t('a fake staff table does not make an admin',E(r) or r2==[(None,)],(r,r2))
print(f'RESULT {ok} passed, {bad} failed')
