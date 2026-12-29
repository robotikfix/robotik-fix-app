#!/bin/sh
# Robotik server, security update 2: workshop, fleet and partner garage photos open only for the right people,
# and internal database jobs can no longer be started from outside. Backs up first; tests itself; safe to run again; never prints a secret.
# Run as root (Termius), AFTER update-all.sh has brought the apps to 11.9:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/security-update-2.sh -o /root/security-update-2.sh && sh /root/security-update-2.sh
# To put everything back:  sh /root/security-update-2.sh undo
set -e
RAW="${RAW:-https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.16.0}/deploy/server}"
APPS=/srv/robotik/apps
NAMES=fc_agent_expire,fc_agent_set_secret,fc_daily,fc_drill_queue_run,fc_enqueue,fc_erp_run,fc_fuel_one,fc_recovery_drill,fc_recovery_drill_all,fc_report_html,fc_restore_test,fc_restore_test_all,fc_send_queue,fc_msg_result,fc_snapshot_all,fc_snapshot_fleet,fc_track_clean,fc_track_set_secret,rf_agent_setting,rf_track_setting,rf_media_list,rf_erp_deleted,rf_erp_doctype,rf_erp_fetch,rf_erp_get,rf_erp_inv,rf_erp_msg,rf_erp_rec,rf_erp_retry,rf_erp_send,rf_erp_stock,rf_erp_validate,rf_erp_validate_base,rf_erp_view,rf_snapshot_open,rf_snapshot_records,rf_payment_to_review,rf_post_verified_paystack
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."
val() { grep "^$2=" "/srv/supabase-$1/.env" | head -n1 | cut -d= -f2- | tr -d "\"'"; }
q() { n=$1; shift; docker exec -i -e PGPASSWORD="$(val "$n" POSTGRES_PASSWORD)" "$n-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$@"; }
DBS=""; for n in hq fleet; do [ -f "/srv/supabase-$n/.env" ] && docker ps --format '{{.Names}}' | grep -qx "$n-db" && DBS="$DBS $n"; done
[ -n "$DBS" ] || fail "the workshop and fleet databases are not running."

if [ "$1" = undo ]; then
  for n in $DBS; do
    q "$n" -c "update storage.buckets set public = true where id = 'rf-media'" -c "do \$\$ declare r record; begin if to_regclass('rf_private.closed_functions') is not null then for r in select fn from rf_private.closed_functions loop execute 'grant execute on function ' || r.fn || ' to anon, authenticated'; end loop; delete from rf_private.closed_functions; end if; end \$\$" >/dev/null && echo "$n: put back"
  done; exit 0
fi

grep -q '"version": "11\.\(9\|[1-9][0-9]\)' "$APPS/version.json" 2>/dev/null || fail "the apps on this server are older than 11.9. Run update-all.sh first, then this again. Nothing was changed."
say "Backing up every database first"
command -v robotik-backup >/dev/null || fail "robotik-backup is not installed."
robotik-backup || fail "the backup did not finish, so nothing was changed."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsSL "$RAW/security-2.sql" -o "$T/s.sql" && grep -q 'Robotik security update 2' "$T/s.sql" || fail "could not download security-2.sql."
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > "$T/t.png"

for n in $DBS; do
  U=$(val "$n" SUPABASE_PUBLIC_URL | sed 's#/*$##'); [ "$n" = hq ] && H=true || H=false
  # the test picture sits in its own folder and is removed at the end
  P="robotik-check/$(date +%s).png"; S=$(val "$n" SERVICE_ROLE_KEY)
  up() { code -X "$1" "$U/storage/v1/object/rf-media/$P" -H "Authorization: Bearer $S" -H "apikey: $S" -H 'Content-Type: image/png' $2 $3; }
  say "$n: closing internal jobs and preparing private photo links"
  Z=$(val "$n" JWT_SECRET); [ -n "$Z" ] || fail "could not read the settings of $n. Nothing was changed there."
  { printf '%s\n' '\getenv secret RFKEY'; cat "$T/s.sql"; } | docker exec -i -e PGPASSWORD="$(val "$n" POSTGRES_PASSWORD)" -e RFKEY="$Z" "$n-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -v base="$U" -v is_hq=$H -v names="$NAMES" -qAt >"$T/out" 2>"$T/err" \
    || { grep -v NOTICE "$T/err" | head -n 5; fail "the $n database refused the change, so it was left as it was."; }
  unset Z
  grep -o 'wrapped .*\|CLOSED .*\|LEFT OPEN.*' "$T/err" || true
  say "$n: testing a private link before locking the photos"
  c=$(up POST --data-binary "@$T/t.png"); [ "$c" = 200 ] || fail "$n: could not store the test picture ($c). The photos were not locked."
  L="$U/storage/v1/object/sign/rf-media/$P?token=$(q "$n" -c "select rf_private.media_token('$P')")"
  c=$(code "$L"); [ "$c" = 200 ] || { up DELETE >/dev/null; fail "$n: the private link did not open ($c). The photos were not locked, so everything still works as before."; }
  WHO="select set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true) from public.rf_staff where active limit 1"
  tot=$(q "$n" -c "select count(*) from storage.objects where bucket_id = 'rf-media' and name not like 'robotik-check/%'")
  see=$(printf '%s;\n' "begin" "$WHO" "set local role authenticated" "select 'SEES ' || count(*) from storage.objects where bucket_id = 'rf-media' and name not like 'robotik-check/%'" "rollback" | q "$n" 2>/dev/null | sed -n 's/^SEES //p') || true
  echo "Stored photos: $tot. A signed-in member can open: ${see:-could not test}"
  if [ "$n" = hq ] && [ "$tot" -gt 0 ] && [ "${see:-0}" != "$tot" ]; then up DELETE >/dev/null; fail "hq: staff could not open every photo, so the photos were not locked."; fi
  q "$n" -c "update storage.buckets set public = false where id = 'rf-media'" >/dev/null; sleep 3
  a=$(code "$U/storage/v1/object/public/rf-media/$P"); b=$(code "$L"); x=$(code "${L}x")
  if [ "$a" = 200 ] || [ "$b" != 200 ] || [ "$x" = 200 ]; then
    q "$n" -c "update storage.buckets set public = true where id = 'rf-media'" >/dev/null; up DELETE >/dev/null; fail "$n: the lock did not behave (old link $a, private link $b, changed link $x). It was taken off again."; fi
  up DELETE >/dev/null
  echo "$n: locked. Old open link refused ($a), private link opens ($b), changed link refused ($x)."
done
echo; echo "DONE. Now open a job with photos in the workshop app and a customer tracking link, and check that the pictures show."
echo "If something is wrong:  sh /root/security-update-2.sh undo"
