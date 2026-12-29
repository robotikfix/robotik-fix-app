#!/bin/bash
# Real Caddy in real Docker with real firewall rules, a stand-in Cloudflare edge and an outside visitor (network namespaces).
# Needs root, Docker and a Caddy binary:  CADDY=/path/caddy bash tests/shield/run.sh     Touches only its own containers and networks.
R=$(cd "$(dirname "$0")/../.." && pwd); W=$(mktemp -d /tmp/shield.XXXX); ok=0; bad=0; S="$R/deploy/server/robotik-shield.sh"
t() { if (eval "$2") >/tmp/t.out 2>&1; then ok=$((ok+1)); echo "✓ $1"; else bad=$((bad+1)); echo "✗ $1"; tail -c 700 /tmp/t.out; fi; }
clean() { for d in 'vis -o shh-cf' 'cf -o shh-vis'; do iptables -D FORWARD -i shh-$d -j ACCEPT 2>/dev/null; done; docker rm -f caddy sh-back >/dev/null 2>&1; docker network rm supabase_default >/dev/null 2>&1; ip netns del sh-cf 2>/dev/null; ip netns del sh-vis 2>/dev/null; RB_UNIT=$W/u iptables -F ROBOTIK-WEB 2>/dev/null; for p in 80 443; do iptables -D DOCKER-USER -p tcp -m conntrack --ctorigdstport $p --ctdir ORIGINAL -j ROBOTIK-WEB 2>/dev/null; ip6tables -D INPUT -p tcp --dport $p ! -i lo -j DROP 2>/dev/null; done; iptables -X ROBOTIK-WEB 2>/dev/null; [ -n "$EDGE" ] && kill $EDGE 2>/dev/null; }
clean; trap clean EXIT
mkdir -p $W/srv $W/img $W/web/ecosystem/x; cp "$CADDY" $W/img/caddy; (cd $W/img && tar c caddy | docker import -c 'ENV PATH=/' - sh-caddy >/dev/null)
echo '<h1>ok</h1>' > $W/web/index.html; echo '<h1>eco</h1>' > $W/web/ecosystem/index.html; mkdir -p $W/web/app; echo 'x=1' > $W/web/app/rf-wire.js
# the web-server file exactly as the setup scripts write it
sed -n "/Caddyfile.new <<'EOF'/,/^EOF/p" $R/deploy/server/setup-mygarage.sh | sed '1d;$d' > $W/srv/Caddyfile
sed -n "/Caddyfile.apps <<'CADDY'/,/^CADDY/p" $R/deploy/server/setup-apps.sh | sed '1d;$d' > $W/srv/Caddyfile.apps
sed -n "/site-ai <<'EOF'/,/^EOF/p" $R/deploy/server/setup-ai.sh | sed '1d;$d' > $W/srv/Caddyfile.site-ai
sed -n '/site-ecosystem <<CADDY/,/^CADDY/p' $R/deploy/server/setup-ecosystem.sh | sed '1d;$d;s/\$DOMAIN/ecosystem.robotikfix.com/' > $W/srv/Caddyfile.site-ecosystem
for n in hq fleet; do sed -n '/Caddyfile.api-\$NAME" <<EOF/,/^EOF/p' $R/deploy/server/install-extra-database.sh | sed "1d;\$d;s/\\\$DOMAIN/api-$n.robotikfix.com/;s/\\\$NAME/$n/" > $W/srv/Caddyfile.api-$n; done
cat $W/srv/Caddyfile.apps $W/srv/Caddyfile.api-* $W/srv/Caddyfile.site-* >> $W/srv/Caddyfile
sed -i -E 's/^([a-z0-9].*\{)$/\1\n tls internal/' $W/srv/Caddyfile; cp $W/srv/Caddyfile $W/first
printf ':8000, :8090 {\n respond "xff={header.X-Forwarded-For} cf={header.CF-Connecting-IP} real={header.X-Real-IP}"\n}\n' > $W/back.conf
docker network create supabase_default >/dev/null
docker run -d --name sh-back --network supabase_default --network-alias supabase-envoy --network-alias hq-envoy --network-alias fleet-envoy --network-alias robotik-ai-gateway -v $W/back.conf:/c:ro sh-caddy /caddy run --config /c --adapter caddyfile >/dev/null
docker run -d --name caddy --network supabase_default -p 80:80 -p 443:443 -v $W/srv/Caddyfile:/etc/caddy/Caddyfile:ro -v $W/web:/srv/apps -v $W/web:/srv/site -v $W/web:/srv/mygarage -v $W/web:/srv/mgconfig sh-caddy /caddy run --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
for x in "cf 173.245.48" "vis 203.0.113"; do set -- $x; ip netns add sh-$1; ip link add shh-$1 type veth peer name shn-$1; ip link set shn-$1 netns sh-$1; ip addr add $2.1/24 dev shh-$1; ip link set shh-$1 up; ip netns exec sh-$1 ip addr add $2.10/24 dev shn-$1; ip netns exec sh-$1 ip link set shn-$1 up; ip netns exec sh-$1 ip link set lo up; ip netns exec sh-$1 ip route add default via $2.1; done
F() { iptables $1 FORWARD -i shh-vis -o shh-cf -j ACCEPT; iptables $1 FORWARD -i shh-cf -o shh-vis -j ACCEPT; }; F -I
cat > $W/edge <<'EOF2'
{
 admin off
 local_certs
 skip_install_trust
}
https:// {
 tls internal {
  on_demand
 }
 header cf-ray stand-in
 reverse_proxy https://173.245.48.1:443 {
  header_up Host {host}
  header_up CF-Connecting-IP {remote_host}
  transport http {
   tls_insecure_skip_verify
   tls_server_name {host}
  }
 }
}
EOF2
HOME=$W NO_PROXY=173.245.48.1 no_proxy=173.245.48.1 ip netns exec sh-cf $CADDY run --config $W/edge --adapter caddyfile >$W/edge.log 2>&1 & EDGE=$!; sleep 6
cat > $W/systemctl <<EOF3
#!/bin/sh
echo "\$@" >> $W/sysctl.log
EOF3
chmod +x $W/systemctl; export PATH=$W:$PATH
export RB_CADDYFILE=$W/srv/Caddyfile RB_BIN=$W/robotik-shield RB_KEEP=$W/keep RB_IP=203.0.113.1 RB_AI=$W/noai RB_UNIT=$W/unit RB_WAIT=2 RB_LOCK=$W/lk
N="--noproxy robotikfix.com,robotikfix.com.ng,203.0.113.1"; GREY="$N -k --connect-to ::173.245.48.1:"; ORANGE="$N --interface 203.0.113.1 -k --connect-to ::173.245.48.10:"
C="curl $N -sk --max-time 6"; vis() { ip netns exec sh-vis $C --connect-to ::203.0.113.1: "$@"; }; viscf() { ip netns exec sh-vis $C --connect-to ::173.245.48.10: "$@"; }
A=https://api-hq.robotikfix.com/rest/v1/x; AI=https://ai.robotikfix.com/x; M=https://api.robotikfix.com/rest/v1/x
echo "== before"
t "today: MotaMi believes an address the visitor typed (the weakness)" 'vis -H "CF-Connecting-IP: 9.9.9.9" $M | grep "cf=9.9.9.9"'
t "check works before anything is done: all grey, 11 addresses" 'RB_CURL="$GREY" sh $S check | tee /dev/stderr | grep -q "11 of 11"'
t "lock is refused while grey" '! RB_CURL="$GREY" sh $S lock'
echo "== prepare"
sed -i 's/^:8000/:8000/' $W/back.conf
t "a broken settings file is refused and put back" 'cp $W/first $W/k; printf "\nnot a { real\n" >> $W/srv/Caddyfile; cp $W/srv/Caddyfile $W/broken; ! RB_CURL="$GREY" sh $S prepare; r=$?; cmp $W/broken $W/srv/Caddyfile; q=$?; cat $W/first > $W/srv/Caddyfile; rm -rf $W/keep; [ $r = 0 ] && [ $q = 0 ]'
t "prepare finishes" 'RB_CURL="$GREY" sh $S prepare | tee /dev/stderr | grep -q "^DONE"'
cp $W/srv/Caddyfile $W/after1
t "prepare again changes nothing more" 'RB_CURL="$GREY" sh $S prepare >/dev/null && cmp $W/after1 $W/srv/Caddyfile'
t "grey visitor: the real address arrives, a typed one does not" 'for u in $A $AI $M; do vis -H "X-Forwarded-For: 8.8.8.8" -H "CF-Connecting-IP: 9.9.9.9" -H "X-Real-IP: 7.7.7.7" $u | grep -qx "xff=203.0.113.10 cf=203.0.113.10 real=203.0.113.10" || exit 1; done'
t "orange visitor: the real address arrives, not Cloudflare’s" 'for u in $A $AI $M; do viscf -H "X-Forwarded-For: 8.8.8.8" $u | grep -qx "xff=203.0.113.10 cf=203.0.113.10 real=203.0.113.10" || exit 1; done'
t "private answers are never kept by Cloudflare; app files for one minute" 'vis -D - -o /dev/null $A | grep -qi "cdn-cache-control: no-store" && vis -D - -o /dev/null $AI | grep -qi "cdn-cache-control: no-store" && vis -D - -o /dev/null https://app.robotikfix.com/app/rf-wire.js | grep -qi "cdn-cache-control: max-age=60"'
t "security headers are still there" 'vis -D - -o /dev/null $A | grep -qi strict-transport && vis -D - -o /dev/null https://app.robotikfix.com/ | grep -qi "x-frame-options: SAMEORIGIN"'
t "hidden folders stay hidden, admin panel stays 404" '[ $(vis -o /dev/null -w "%{http_code}" https://api-hq.robotikfix.com/) = 404 ] && mkdir -p $W/web/deploy && echo s > $W/web/deploy/x.sh && [ $(vis -o /dev/null -w "%{http_code}" https://app.robotikfix.com/deploy/x.sh) = 404 ]'
t "the kept setup parts carry the new lines too" 'for f in $W/srv/Caddyfile.api-hq $W/srv/Caddyfile.site-ai; do grep -q "header_up CF-Connecting-IP" $f || exit 1; done; ! grep -q trusted_proxies $W/srv/Caddyfile.api-hq'
t "a visitor using Cloudflare’s own WARP app is still seen as himself" 'ip netns exec sh-cf $C --connect-to ::173.245.48.1: -H "CF-Connecting-IP: 104.28.7.7" $A | grep -qx "xff=104.28.7.7 cf=104.28.7.7 real=104.28.7.7"'
echo "== orange and lock"
t "check: all orange, real address seen" 'RB_CURL="$ORANGE" sh $S check | tee /dev/stderr > $W/ck; grep -q "all 11 addresses go through" $W/ck && grep -q "sees the visitor.s real address" $W/ck && ! grep "^CHECK" $W/ck'
t "undo is refused while orange" '! RB_CURL="$ORANGE" sh $S undo'
t "lock finishes" 'RB_CURL="$ORANGE" sh $S lock | tee /dev/stderr | grep -q "^DONE"'
t "locked: an outside visitor cannot reach the server directly (443 and 80)" '! vis $A && ! ip netns exec sh-vis $C http://203.0.113.1/'
t "locked: the same visitor through Cloudflare still works" 'viscf $A | grep -q "xff=203.0.113.10 "'
t "locked: containers can still call out and each other" 'docker exec sh-back /caddy version'
t "locked twice leaves one rule per port" 'sh $W/robotik-shield fw-on; [ $(iptables -S DOCKER-USER | grep -c ROBOTIK-WEB) = 2 ]'
t "after a Docker restart the start-up service closes it again" 'grep -q "fw-on" $W/unit && grep -q "enable --now robotik-shield" $W/sysctl.log'
t "SSH and other ports have no new rule" '! iptables -S | grep -E "ROBOTIK|INPUT" | grep -qE "dport 22"'
echo "== back out"
t "undo is refused while locked" '! RB_CURL="$GREY" sh $S undo'
t "unlock opens it" 'sh $S unlock && vis $A | grep -q xff && ! iptables -S | grep -q ROBOTIK'
t "undo gives back the exact old file" 'RB_CURL="$GREY" sh $S undo && cmp $W/first $W/srv/Caddyfile && vis $A | grep -q xff'
t "a setup script that writes the file again keeps the lines" 'cp $S $W/rs; sh $W/rs refit $W/srv/Caddyfile main && grep -q trusted_proxies $W/srv/Caddyfile && docker exec caddy /caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'
[ $bad = 0 ] || { tail -5 $W/edge.log | cut -c1-600; ip netns exec sh-vis curl $N -skv --max-time 5 --connect-to ::173.245.48.10: https://api.robotikfix.com/rest/v1/x 2>&1 | tail -12; }
echo "$ok passed, $bad failed"; [ $bad = 0 ]
