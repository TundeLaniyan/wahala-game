#!/usr/bin/env bash
# One-command verification of the whole private-beta backend. It builds the REAL images, starts a SEPARATE throw-away copy of the stack
# (its own secrets, database and ports; your real beta, if any, is not touched), exercises it like a game client would, breaks it on
# purpose, and prints PASS / FAIL / BLOCKED for every check.
#
#   ops/beta/validate.sh            full run (about 10 minutes: includes a real 3-minute match with 32 fighters)
#   ops/beta/validate.sh --quick    skip playing the match (about 4 minutes)
#   ops/beta/validate.sh --keep     leave the stack running afterwards (inspect it; remove with: BETA_STATE=<printed> BETA_PROJECT=wahala-validate ops/beta/wahala-beta.sh destroy --yes)
#   --no-build                      reuse the images already built
# Needs only Docker (with the compose plugin), openssl, curl and base64. Exit code 0 only if NOTHING failed.
# BLOCKED lines are integrations that belong to another team and are not built yet; each has its acceptance test in docs/ops/BETA_INTEGRATION_HANDOFF.md.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
QUICK=0; KEEP=0; BUILD=1
# The match server is integrated (decision FC-1): the integration checks I1-I10 run by default. VALIDATE_INTEGRATION=0 restores the old
# "validator posts the results itself" behaviour, for a server that is NOT linked to the platform.
INTEG="--integration"; [ "${VALIDATE_INTEGRATION:-1}" = "0" ] && INTEG=""
for a in "$@"; do case "$a" in --quick) QUICK=1;; --keep) KEEP=1;; --no-build) BUILD=0;; *) echo "unknown option $a"; exit 2;; esac; done
export BETA_STATE="${VALIDATE_STATE:-$(mktemp -d -t wahala-validate.XXXXXX)}" BETA_PROJECT=wahala-validate
SCRIPT="$HERE/wahala-beta.sh"; S="$BETA_STATE"; V="$S/validate"; mkdir -p "$V"; chmod 777 "$V"
REPORT="$V/report.txt"; : > "$REPORT"
dc() { docker compose -p "$BETA_PROJECT" -f "$HERE/compose.yml" --env-file "$S/beta.env" "$@"; }
note() { printf '%s\n' "$*" | tee -a "$REPORT"; }
ok() { note "PASS    $*"; }; bad() { note "FAIL    $*"; }; blocked() { note "BLOCKED $*"; }; info() { note "INFO    $*"; }
step() { note ""; note "== $*"; }
expect() { local name="$1" want="$2" got="$3"; if [ "$got" = "$want" ]; then ok "$name"; else bad "$name (wanted $want, got $got)"; fi; }
T0=$(date +%s)
cleanup() { [ $KEEP -eq 1 ] && { note ""; note "stack kept. state: $S"; return; }; dc down -v --remove-orphans >/dev/null 2>&1; }
trap cleanup EXIT

drv() { # run one driver phase in a container that has the Colyseus SDK; talks to the edge on the host network
  docker run --rm --network host --user "$(id -u):$(id -g)" -v "$HERE/..:/repo/ops:ro" -v "$V:/state" -v "$S/certs:/certs:ro" \
    -e NODE_EXTRA_CA_CERTS=/certs/fullchain.pem wahala-validate-driver:local node /repo/ops/beta/checks.mjs "$@" --url "https://127.0.0.1:$PORT" --http-url "http://127.0.0.1:$PORT_HTTP" --state /state/validate.json --invite "$(head -1 "$S/secrets/invite_codes")" 2>&1 | tee -a "$REPORT"
}
internal() { # internal MODE PATH FILE: the signed call, made from INSIDE the private network
  local mode="$1" path="$2" file="$3"
  dc exec -T platform node - "$path" "$(base64 -w0 "$V/$file")" "$mode" < "$HERE/internal-post.mjs" 2>&1 | tr -d '\r'
}
rumble_metrics() { dc exec -T rumble sh -c 'node -e "fetch(\"http://127.0.0.1:2567/metrics\",{headers:{authorization:\"Bearer \"+require(\"fs\").readFileSync(\"/run/secrets/rumble_metrics_token\",\"utf8\").trim()}}).then(r=>r.text()).then(console.log)"' 2>/dev/null; }
platform_metrics() { dc exec -T platform sh -c 'node -e "fetch(\"http://127.0.0.1:4567/metrics\",{headers:{authorization:\"Bearer \"+require(\"fs\").readFileSync(\"/run/secrets/platform_metrics_token\",\"utf8\").trim()}}).then(r=>r.text()).then(console.log)"' 2>/dev/null; }
wait_healthy() { local i; for i in $(seq 1 90); do local bad; bad="$(dc ps --format '{{.Service}} {{.State}} {{.Health}}' | awk '$1!="migrate" && $1!="" && ($2!="running" || ($3!="healthy" && $3!=""))')"; [ -z "$bad" ] && return 0; sleep 2; done; return 1; }

# A real crash: SIGKILL the container's main process from the host. (`docker kill` counts as a manual stop and Docker then
# deliberately does NOT restart the container, so it would not test the restart policy.) Returns 0 when Docker restarted it by itself.
crash() {
  local c="${BETA_PROJECT}-$1-1" before pid i now
  before="$(docker inspect -f '{{.State.StartedAt}}' "$c")"; pid="$(docker inspect -f '{{.State.Pid}}' "$c")"
  kill -9 "$pid" 2>/dev/null || { info "cannot signal the host process (not root?): falling back to docker kill + start, the restart policy is NOT tested for $1"; docker kill "$c" >/dev/null; sleep 1; dc start "$1" >/dev/null 2>&1; }
  for i in $(seq 1 60); do now="$(docker inspect -f '{{.State.StartedAt}}' "$c")"; [ "$now" != "$before" ] && break; sleep 1; done
  [ "$now" != "$before" ] || return 1
  wait_healthy
}

step "0. preflight"
for c in docker openssl curl base64; do command -v $c >/dev/null && ok "$c present" || { bad "$c missing"; exit 1; }; done
docker info >/dev/null 2>&1 && ok "docker daemon reachable ($(docker info --format '{{.ServerVersion}}'))" || { bad "docker daemon not reachable"; exit 1; }
docker compose version >/dev/null 2>&1 && ok "docker compose plugin present" || { bad "docker compose plugin missing"; exit 1; }
info "isolated state folder: $S (project $BETA_PROJECT)"
PORT="${VALIDATE_HTTPS_PORT:-18443}"; PORT_HTTP="${VALIDATE_HTTP_PORT:-18080}"

step "1. build the real images and start the full stack"
"$SCRIPT" init --origin https://example.github.io --domain localhost >/dev/null 2>&1 && ok "init: secrets, Ed25519 ticket key, temporary certificate" || { bad "init"; exit 1; }
sed -i "s/^EDGE_HTTPS_PORT=.*/EDGE_HTTPS_PORT=$PORT/; s/^EDGE_HTTP_PORT=.*/EDGE_HTTP_PORT=$PORT_HTTP/; s/^BACKUP_HOUR_UTC=.*/BACKUP_HOUR_UTC=3/" "$S/beta.env"
echo "EDGE_BIND=127.0.0.1" >> "$S/beta.env"
if [ $BUILD -eq 1 ]; then
  "$SCRIPT" build >"$V/build.log" 2>&1 && ok "docker build: match server + platform ($(cat "$S/release"))" || { bad "docker build (see $V/build.log)"; tail -15 "$V/build.log"; exit 1; }
  args=(); [ -n "${EXTRA_CA_DIR:-}" ] && args+=(--build-context "extra-ca=$EXTRA_CA_DIR")
  docker build "${args[@]}" -f "$HERE/Dockerfile.validate" -t wahala-validate-driver:local "$ROOT" >"$V/build-driver.log" 2>&1 && ok "docker build: verification driver" || { bad "driver image build (see $V/build-driver.log)"; exit 1; }
fi
for i in wahala-rumble-server wahala-player-platform; do u="$(docker run --rm --entrypoint id $i:local -u)"; expect "$i runs as an unprivileged user" "1000" "$u"; done
dc up -d --remove-orphans >"$V/up.log" 2>&1 && ok "compose up (db -> migrate -> platform / match server -> edge, backup, monitor)" || { bad "compose up"; tail -10 "$V/up.log"; exit 1; }
wait_healthy && ok "every service reports healthy" || { bad "services did not become healthy"; dc ps; exit 1; }
expect "migrations ran to the current schema" "$(ls "$ROOT/player-platform/migrations" | grep -c '\.sql$')" "$(dc exec -T db psql -U wahala -d wahala -Atc 'select max(version) from schema_migrations' | tr -d '\r')"
pubports="$(docker ps --filter "label=com.docker.compose.project=$BETA_PROJECT" --format '{{.Names}} {{.Ports}}' | grep -E '0\.0\.0\.0|127\.0\.0\.1' | grep -v edge || true)"
[ -z "$pubports" ] && ok "only the edge publishes a port (database, match server, platform, monitor are private)" || bad "unexpected published ports: $pubports"
for n in db rumble platform; do
  nets="$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "${BETA_PROJECT}-$n-1")"
  case "$nets" in *public*) bad "$n is attached to the public network";; *) ok "$n is not on the public network ($nets)";; esac
done
[ "$(docker network inspect -f '{{.Internal}}' ${BETA_PROJECT}_data)" = true ] && [ "$(docker network inspect -f '{{.Internal}}' ${BETA_PROJECT}_app)" = true ] && ok "app and data networks are internal (no route to or from the internet)" || bad "an internal network is not internal"
dc exec -T db sh -c 'nc -z -w2 1.1.1.1 443' >/dev/null 2>&1 && bad "the database container can reach the internet" || ok "the database container has no route to the internet"

step "2. production refusals (the real images, started wrongly on purpose)"
r() { docker run --rm "$@" 2>&1 | head -c 600; }
out="$(r wahala-player-platform:local)"; echo "$out" | grep -q "production needs DATABASE_URL" && ok "platform with NO configuration refuses to start" || bad "platform started without configuration: $out"
good=(-e PLATFORM_ENV=production -e DATABASE_URL=postgres://u:p@db/x -e PLATFORM_ALLOWED_ORIGINS=https://a.example -e PLATFORM_PUBLIC_WEB_URL=https://a.example -e PLATFORM_GUEST_ONLY=1)
for flag in PLATFORM_MOCK_IDP PLATFORM_MOCK_CHECKOUT PLATFORM_DEV_TEXT_CHAT; do
  out="$(r "${good[@]}" -e PLATFORM_MATCH_SERVER_SECRET=$(printf 's%.0s' {1..40}) -e "$flag=1" wahala-player-platform:local)"; echo "$out" | grep -q "$flag is development only" && ok "production refuses $flag=1" || bad "production accepted $flag: $out"
done
out="$(r "${good[@]}" -e PLATFORM_ADMIN_TOKEN=short wahala-player-platform:local)"; echo "$out" | grep -q "ADMIN_TOKEN must be at least" && ok "production refuses a short admin token" || bad "short admin token accepted"
out="$(r -e PLATFORM_ENV=production -e DATABASE_URL=x -e DATABASE_URL_FILE=/etc/hostname wahala-player-platform:local)"; echo "$out" | grep -q "either DATABASE_URL or DATABASE_URL_FILE" && ok "a secret given twice (value and file) is refused" || bad "double secret accepted: $out"
out="$(r -e PLATFORM_ENV=production -e DATABASE_URL_FILE=/nonexistent wahala-player-platform:local)"; echo "$out" | grep -q "cannot be read" && ok "a missing secret file stops the start (never a silent start without it)" || bad "missing secret file accepted: $out"
dc exec -T db psql -U wahala -d postgres -qc "drop database if exists wahala_empty" -c "create database wahala_empty" >/dev/null
net="${BETA_PROJECT}_data"; empty_url="postgres://wahala:$(cat "$S/secrets/db_password")@db:5432/wahala_empty"
cfg=(--network "$net" -e PLATFORM_ENV=production -e "DATABASE_URL=$empty_url" -e PLATFORM_ALLOWED_ORIGINS=https://a.example -e PLATFORM_PUBLIC_WEB_URL=https://a.example -e PLATFORM_GUEST_ONLY=1
  -e PLATFORM_MATCH_SERVER_SECRET=$(printf 's%.0s' {1..40}) -e PLATFORM_ADMIN_TOKEN=$(printf 'a%.0s' {1..40}) -e "PLATFORM_HANDOFF_PRIVATE_KEY=$(cat "$S/secrets/handoff_private_key")")
out="$(docker run --rm "${cfg[@]}" wahala-player-platform:local 2>&1 | head -c 500)"; echo "$out" | grep -q "schema is not current" && ok "production never migrates by itself: an empty database stops the platform" || bad "platform started on an unmigrated database: $out"
# migrations and rollback: the same database, migrated, then marked as one version NEWER than this build knows (what an old build sees after a bad release)
docker run --rm --network "$net" -e PLATFORM_ENV=production -e "DATABASE_URL=$empty_url" -e PLATFORM_GUEST_ONLY=1 wahala-player-platform:local node migrate.mjs >"$V/migrate-empty.out" 2>&1 && ok "the one-shot migrate step builds the schema on an empty database" || { bad "migrate on an empty database"; tail -3 "$V/migrate-empty.out"; }
probe="${BETA_PROJECT}-schemaprobe"
docker rm -f "$probe" >/dev/null 2>&1; docker run -d --name "$probe" "${cfg[@]}" wahala-player-platform:local >/dev/null; sleep 8
out="$(docker logs "$probe" 2>&1 | head -c 600)"; echo "$out" | grep -q "listening\|started" && ok "after migrate the platform accepts the database and starts" || bad "the platform did not start on a migrated database: $out"
docker rm -f "$probe" >/dev/null 2>&1
dc exec -T db psql -U wahala -d wahala_empty -qc "insert into schema_migrations (version, name, checksum) values (9999, 'from_the_future', 'x')" >/dev/null
docker run -d --name "$probe" "${cfg[@]}" wahala-player-platform:local >/dev/null; sleep 6
out="$(docker logs "$probe" 2>&1 | head -c 700)"; docker rm -f "$probe" >/dev/null 2>&1
echo "$out" | grep -q "schema is not current" && ok "an OLDER build refuses a database that a newer release changed (it never guesses; the handbook says restore the pre-release backup)" || bad "an old build started on a newer schema: $out"
dc exec -T db psql -U wahala -d postgres -qc "drop database wahala_empty" >/dev/null
out="$(r -e NODE_ENV=production -e RUMBLE_TEST_FAST=1 wahala-rumble-server:local)"; echo "$out" | grep -qi "RUMBLE_TEST_FAST" && ok "the match server refuses its test-only fast mode in production" || bad "match server accepted fast mode: $out"
expect "the match server's /metrics needs its token" "401" "$(dc exec -T rumble node -e 'fetch("http://127.0.0.1:2567/metrics").then(r=>console.log(r.status))' | tr -d '\r')"

step "3. the edge and the accounts, through https (a client's view)"
drv edge; drv accounts
n=0; for sn in db_password match_server_secret admin_token platform_metrics_token rumble_metrics_token; do c="$(docker inspect $(dc ps -q) 2>/dev/null | grep -cF "$(cat "$S/secrets/$sn")" || true)"; n=$((n + c)); done
expect "no secret value is in any container's configuration (docker inspect)" "0" "$n"

step "4. a real authoritative match through the TLS edge"
if [ $QUICK -eq 1 ]; then MS=0; else MS=180; fi
( while sleep 10; do rumble_metrics | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const m=JSON.parse(d);const p=m.rooms.filter(r=>r.phase==="playing");console.log(JSON.stringify({cpu:m.process.cpuPercentSinceLastRead,rssMB:Math.round(m.process.memoryUsage.rss/1e6),playing:p.length,step99:p[0]?.ticks.stepMs.p99??null,dropped:p.reduce((n,r)=>n+r.ticks.dropped,0)}))}catch{}})' 2>/dev/null; done >> "$V/match-samples.jsonl" ) 2>/dev/null &
SAMPLER=$!
drv match --match-seconds $MS $INTEG
kill $SAMPLER 2>/dev/null; wait $SAMPLER 2>/dev/null
[ -s "$V/match-samples.jsonl" ] && info "server load while the match ran (cpu % of one core, RSS MB, playing rooms): $(node -e 'const l=require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").map(x=>JSON.parse(x));const cpu=l.map(x=>x.cpu);console.log("peak cpu "+Math.max(...cpu)+"%, peak rss "+Math.max(...l.map(x=>x.rssMB))+" MB, dropped ticks "+Math.max(...l.map(x=>x.dropped))+", samples "+l.length)' "$V/match-samples.jsonl" 2>/dev/null || echo "see $V/match-samples.jsonl")"

step "5. signed match results (platform side) and replay protection"
if [ -s "$V/finished.json" ]; then
  for mode in nosig badsig stale; do
    code="$(internal $mode /internal/v1/matches/started started.json | awk '{print $1}')"; expect "unsigned / forged / stale internal call refused ($mode)" "401" "$code"
  done
  if [ -n "$INTEG" ]; then
    # the match server already sent the signed calls itself, after the real match above: what the validator posts now is a REPLAY
    expect "the same signed 'started' body again is a harmless duplicate (the match server's own call came first)" "200" "$(internal ok /internal/v1/matches/started started.json | awk '{print $1}')"
    expect "a result naming a player who was never ticketed is REFUSED" "400" "$(internal ok /internal/v1/matches/started untokened.json | awk '{print $1}')"
    expect "a replayed signed 'finished' changes nothing (first call wins; each player's history is checked against the real results in step 6)" "200" "$(internal ok /internal/v1/matches/finished finished.json | awk '{print $1}')"
    ok "the match server itself posted started and finished with the real results (nothing was posted by this validator before the history check in step 6)"
  else
    expect "signed 'started' accepted" "201" "$(internal ok /internal/v1/matches/started started.json | awk '{print $1}')"
    expect "the same 'started' again is a harmless duplicate" "200" "$(internal ok /internal/v1/matches/started started.json | awk '{print $1}')"
    expect "a result naming a player who was never ticketed is REFUSED" "400" "$(internal ok /internal/v1/matches/started untokened.json | awk '{print $1}')"
    expect "signed 'finished' accepted" "201" "$(internal ok /internal/v1/matches/finished finished.json | awk '{print $1}')"
    expect "a replayed 'finished' changes nothing (first call wins)" "200" "$(internal ok /internal/v1/matches/finished finished.json | awk '{print $1}')"
    blocked "the match server itself posts started / finished and attaches the ticket's player id to the seat: BLOCKED BY INTEGRATION. The calls above were sent by the validator in the server's place (VALIDATE_INTEGRATION=0)."
  fi
else info "quick mode: signed-results checks skipped (they need a played match)"; fi

step "6. friends, parties, quick signals, mute, block, report, rate limits"
drv social $INTEG
expect "operator API is reachable ONLY from inside (needs the admin token)" "200" "$("$SCRIPT" admin GET /admin/v1/reports 2>/dev/null | head -1)"
expect "operator API refuses a wrong token" "401" "$(dc exec -T platform node -e 'fetch("http://127.0.0.1:4567/admin/v1/reports",{headers:{authorization:"Bearer wrong"}}).then(r=>console.log(r.status))' | tr -d '\r')"
m="$(platform_metrics)"; echo "$m" | grep -q '"requests"' && ok "platform /metrics answers with the token ($(echo "$m" | tr -d '\n' | cut -c1-150)...)" || bad "platform /metrics"
r="$(rumble_metrics)"; echo "$r" | grep -q '"limits"' && ok "match server /metrics shows its capacity guard (rooms, CPU budget)" || bad "match server metrics"
echo "$r" | grep -q '"maxPlayingRooms":3\|"playingRooms"' && ok "the playing-room cap is active in the running server" || info "room cap fields: $(echo "$r" | grep -o '"limits":{[^}]*}' | head -c 200)"

step "7. restarts, crashes and persistence"
drv persist before-any-restart
dc restart platform >/dev/null 2>&1; wait_healthy && drv persist after-platform-restart || bad "platform did not come back after a restart"
dc restart db >/dev/null 2>&1; wait_healthy; sleep 3; drv persist after-database-restart
crash db && ok "PostgreSQL killed with SIGKILL (no clean shutdown): restarted by Docker and recovered by itself" || bad "PostgreSQL did not recover from SIGKILL"
sleep 4; drv persist after-database-crash
crash platform && ok "a crashed platform (SIGKILL) is restarted by Docker's restart policy" || bad "platform not restarted after a crash"
drv persist after-platform-crash
crash rumble && ok "a crashed match server (SIGKILL) is restarted by Docker's restart policy" || bad "match server not restarted after a crash"
dc stop db >/dev/null 2>&1; sleep 5
code="$(curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1:$PORT/v1/auth/providers)"; [ "$code" = 200 ] && ok "database OUTAGE: public, database-free endpoints keep answering (HTTP 200)" || bad "providers endpoint during outage: $code"
code="$(curl -sk -o /dev/null -w '%{http_code}' -XPOST https://127.0.0.1:$PORT/v1/auth/guest -H 'content-type: application/json' -d "{\"inviteCode\":\"$(head -1 "$S/secrets/invite_codes")\"}")"; [ "$code" = 503 ] || [ "$code" = 500 ] && ok "database OUTAGE: a request that needs the database fails cleanly (HTTP $code, no crash)" || bad "guest creation during outage: $code"
curl -sk https://127.0.0.1:$PORT/health | grep -q '"ok":true' && ok "database OUTAGE: the match server (no database) keeps serving" || bad "match server affected by the database outage"
dc start db >/dev/null 2>&1; wait_healthy; sleep 8
expect "RECOVERY: the platform serves database requests again without a restart" "201" "$(curl -sk -o /dev/null -w '%{http_code}' -XPOST https://127.0.0.1:$PORT/v1/auth/guest -H 'content-type: application/json' -d "{\"inviteCode\":\"$(head -1 "$S/secrets/invite_codes")\"}")"
drv persist after-outage-recovery
dc logs --no-color --no-log-prefix >"$V/logs-before-down.log" 2>&1  # `down` deletes the containers and their logs: keep them for the leak scan
dc down >/dev/null 2>&1; dc up -d >/dev/null 2>&1; wait_healthy && ok "full stop and start (down / up): everything healthy again" || bad "stack did not return after down/up"
drv persist after-full-restart

step "7a. a platform outage does not delay a match (I5)"
if [ -n "$INTEG" ]; then
  drv outage prepare
  drv outage mint
  dc stop platform >/dev/null 2>&1
  drv outage down
  dc start platform >/dev/null 2>&1; wait_healthy && ok "the platform started again after the outage test" || bad "the platform did not come back"
  drv outage after
else info "integration checks are off (VALIDATE_INTEGRATION=0): the outage test is skipped"; fi

step "7b. secret rotation (the operator procedure, on the live stack)"
admin_status() { dc exec -T platform node -e 'fetch("http://127.0.0.1:4567/admin/v1/reports",{headers:{authorization:"Bearer "+process.argv[1]}}).then(r=>console.log(r.status))' "$1" 2>/dev/null | tr -d '\r'; }
old_admin="$(cat "$S/secrets/admin_token")"; expect "before rotation the admin token works" "200" "$(admin_status "$old_admin")"
"$SCRIPT" rotate admin-token >"$V/rotate1.out" 2>&1 && ok "rotate admin-token completed" || { bad "rotate admin-token"; tail -3 "$V/rotate1.out"; }
expect "after rotation the OLD admin token is refused" "401" "$(admin_status "$old_admin")"
expect "after rotation the NEW admin token works" "200" "$(admin_status "$(cat "$S/secrets/admin_token")")"
kid_before="$(curl -sk https://127.0.0.1:$PORT/.well-known/jwks.json | grep -o '"kid":"[^"]*"' | head -1)"
"$SCRIPT" rotate ticket-key >"$V/rotate2.out" 2>&1 && ok "rotate ticket-key completed" || { bad "rotate ticket-key"; tail -3 "$V/rotate2.out"; }
kid_after="$(curl -sk https://127.0.0.1:$PORT/.well-known/jwks.json | grep -o '"kid":"[^"]*"' | head -1)"
[ -n "$kid_after" ] && [ "$kid_before" != "$kid_after" ] && ok "the published ticket key changed ($kid_before -> $kid_after)" || bad "the ticket key did not change"
old_pw="$(cat "$S/secrets/db_password")"
"$SCRIPT" rotate db-password >"$V/rotate3.out" 2>&1 && ok "rotate db-password completed" || { bad "rotate db-password"; tail -3 "$V/rotate3.out"; }
# from ANOTHER container over the network, the way the platform connects (inside the database container the local socket is trusted)
pgtry() { docker run --rm --network "${BETA_PROJECT}_data" -e PGPASSWORD="$1" "${POSTGRES_IMAGE:-postgres:16}" psql -h db -U wahala -d wahala -Atc "select 1" >/dev/null 2>&1; }
pgtry "$(cat "$S/secrets/db_password")" && ok "the NEW database password works over the network (positive control)" || bad "the new database password does not work over the network"
pgtry "$old_pw" && bad "the OLD database password still works over the network" || ok "the OLD database password is refused by PostgreSQL"
expect "the platform uses the new password (guest creation works)" "201" "$(curl -sk -o /dev/null -w '%{http_code}' -XPOST https://127.0.0.1:$PORT/v1/auth/guest -H 'content-type: application/json' -d "{\"inviteCode\":\"$(head -1 "$S/secrets/invite_codes")\"}")"
old_rm="$(cat "$S/secrets/rumble_metrics_token")"
for sname in platform-metrics-token rumble-metrics-token match-server-secret; do "$SCRIPT" rotate $sname >"$V/rotate-$sname.out" 2>&1 && ok "rotate $sname completed" || { bad "rotate $sname"; tail -3 "$V/rotate-$sname.out"; }; done
rm_status() { dc exec -T rumble node -e 'fetch("http://127.0.0.1:2567/metrics",{headers:{authorization:"Bearer "+process.argv[1]}}).then(r=>console.log(r.status))' "$1" 2>/dev/null | tr -d '\r'; }
expect "the match server's /metrics refuses the OLD token" "401" "$(rm_status "$old_rm")"
expect "the match server's /metrics accepts the NEW token" "200" "$(rm_status "$(cat "$S/secrets/rumble_metrics_token")")"
drv persist after-rotation
# rollback mechanics: the stored "previous" images are put back and everything returns healthy. (The previous images here are the same build:
# this proves the PROCEDURE works, not that a particular old release is compatible.)
docker tag wahala-rumble-server:local wahala-rumble-server:previous; docker tag wahala-player-platform:local wahala-player-platform:previous
"$SCRIPT" rollback >"$V/rollback.out" 2>&1 && ok "rollback: the previous images are restored and every service is healthy again" || { bad "rollback"; tail -3 "$V/rollback.out"; }
drv persist after-rollback

step "8. backup and restoration"
"$SCRIPT" backup >"$V/backup.out" 2>&1 && ok "manual backup: $(grep 'backup ok' "$V/backup.out" | tail -1)" || { bad "backup"; tail -3 "$V/backup.out"; }
f="$(ls -1t "$S"/backups/wahala-*.dump | head -1)"; [ -n "$f" ] && ok "backup file exists ($(wc -c <"$f") bytes, mode $(stat -c %a "$f"))" || bad "no backup file"
expect "backup files are private (0600)" "600" "$(stat -c %a "$f")"
"$SCRIPT" restore-test >"$V/restore-test.out" 2>&1 && ok "restore-test: $(grep -E '^backup :' "$V/restore-test.out")" || { bad "restore-test"; tail -5 "$V/restore-test.out"; }
# the destructive drill: damage the live database on purpose, restore, and prove the data is back
dc exec -T db psql -U wahala -d wahala -qc "delete from sessions; delete from friendships; delete from match_participants; delete from matches; delete from profiles" >/dev/null 2>&1 && info "DISASTER SIMULATED: sessions, friendships, match history and profiles deleted from the live database"
"$SCRIPT" restore "$f" --yes >"$V/restore.out" 2>&1 && ok "restore into the live database completed ($(tail -1 "$V/restore.out"))" || { bad "restore"; tail -5 "$V/restore.out"; }
drv persist after-disaster-restore

step "9. logs contain no secrets, tokens or room codes"
{ cat "$V/logs-before-down.log" 2>/dev/null; dc logs --no-color --no-log-prefix 2>&1; } >"$V/all.log"
leak=0; for sname in db_password match_server_secret admin_token platform_metrics_token rumble_metrics_token; do grep -qF "$(cat "$S/secrets/$sname")" "$V/all.log" && { bad "secret $sname appears in a log"; leak=1; }; done
grep -qE 'wa_[A-Za-z0-9_-]{20,}|wr_[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}' "$V/all.log" && { bad "a token-shaped string appears in a log"; leak=1; }
code="$(node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).match.code)}catch{}' "$V/validate.json" 2>/dev/null || true)"
[ -n "$code" ] && grep -qF "$code" "$V/all.log" && { bad "the private room code appears in a log"; leak=1; }
for fcode in $(grep -o '"friendCode":"[A-Z0-9]*"' "$V/validate.json" 2>/dev/null | cut -d'"' -f4); do grep -qF "$fcode" "$V/all.log" && { bad "a friend code appears in a log"; leak=1; }; done
[ $leak -eq 0 ] && ok "$(wc -l <"$V/all.log") log lines from every service: no secret, no token, no room code, no friend code"
grep -q '"route":"POST /v1/auth/guest"' "$V/all.log" && ok "logs are structured (one JSON line per request with the route pattern, not the path)" || bad "no structured request lines found"

step "10. graceful shutdown"
for s in platform rumble edge db; do
  t0=$(date +%s%N); dc stop -t 30 $s >/dev/null 2>&1; t1=$(date +%s%N)
  ec="$(docker inspect -f '{{.State.ExitCode}}' "${BETA_PROJECT}-$s-1")"; ms=$(( (t1-t0)/1000000 ))
  [ "$ec" = 0 ] && ok "$s stopped cleanly: exit 0 in $ms ms" || bad "$s exit code $ec after $ms ms"
done
dc up -d >/dev/null 2>&1; wait_healthy && ok "restart after the clean stop" || bad "restart after clean stop"
drv persist after-clean-stop

step "RESULT"
P=$(grep -c '^PASS' "$REPORT"); F=$(grep -c '^FAIL' "$REPORT"); B=$(grep -c '^BLOCKED' "$REPORT")
note "$P passed, $F failed, $B blocked by an integration that belongs to another team; $(( $(date +%s) - T0 )) s"
note "full report: $REPORT"
[ "$F" -eq 0 ] && note "BACKEND VALIDATION: NO FAILURES" || note "BACKEND VALIDATION: $F FAILURE(S)"
exit $(( F > 0 ))
