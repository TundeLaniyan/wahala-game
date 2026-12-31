#!/usr/bin/env bash
# WAHALA! hosted beta: end-to-end verification on a THROW-AWAY copy of the hosted stack (docs/ops/HOSTED_BETA.md).
# It builds nothing public, buys nothing, touches nothing outside its own state folder and the docker project "wahala-hosted-validate", and removes both at the end.
# What it proves (and what it cannot): the real images, the real edge with TLS, the page, the admission modes, the secured Control Centre driving a SIMULATED run
# (with a forced drop and reconnection), persistence across a stop/start, backup + restore, graceful stops, the monitoring record, and that no secret value is in the
# page, the logs, the containers or the report. It is NOT a human capacity test, and the machine it runs on decides its timing verdict.
#
#   ops/hosted/validate-hosted.sh [--keep] [--skip-build] [--no-sim]
# Needs: docker with compose >= 2.24, node 22, openssl, curl; and the images (built here unless --skip-build). Runs about 8-12 minutes.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
KEEP=0; BUILD=1; SIM=1
for a in "$@"; do case "$a" in --keep) KEEP=1;; --skip-build) BUILD=0;; --no-sim) SIM=0;; *) echo "unknown option $a" >&2; exit 2;; esac; done
export BETA_PROJECT="${BETA_PROJECT:-wahala-hosted-validate}"
V="${VALIDATE_DIR:-$(mktemp -d)}"; export BETA_STATE="$V/state"; mkdir -p "$V"
DOMAIN=rehearsal.wahala.test; PORT=${VALIDATE_PORT:-18443}; HPORT=${VALIDATE_HTTP_PORT:-18080}; PANEL=${VALIDATE_PANEL_PORT:-18077}; BRIDGE=${VALIDATE_BRIDGE_PORT:-18090}
W="$HERE/wahala-hosted.sh"; URL="https://$DOMAIN:$PORT"
REPORT="$V/validate-hosted.txt"; PASS=0; FAILN=0; PANEL_PID=""
note() { printf '%s\n' "$*" | tee -a "$REPORT"; }
ok() { PASS=$((PASS+1)); note "PASS  $*"; }
bad() { FAILN=$((FAILN+1)); note "FAIL  $*"; }
expect() { if [ "$3" = "$2" ]; then ok "$1"; else bad "$1 (wanted $2, got $3)"; fi; }
step() { note ""; note "== $*"; }
dc() { docker compose -p "$BETA_PROJECT" -f "$ROOT/ops/beta/compose.yml" -f "$HERE/compose.hosted.yml" --env-file "$BETA_STATE/beta.env" "$@"; }
cleanup() {
  [ -n "$PANEL_PID" ] && kill "$PANEL_PID" 2>/dev/null
  [ $KEEP -eq 1 ] && { note ""; note "stack kept. state: $BETA_STATE   (remove with: BETA_STATE=$BETA_STATE BETA_PROJECT=$BETA_PROJECT $W destroy --yes)"; return; }
  dc down -v --remove-orphans >/dev/null 2>&1; sed -i "/ $DOMAIN\$/d" /etc/hosts 2>/dev/null || true
}
trap cleanup EXIT
drv() { # a driver phase in a container that has the Colyseus SDK, on the host network (the edge is published on 127.0.0.1)
  docker run --rm --network host --user "$(id -u):$(id -g)" --add-host "$DOMAIN:127.0.0.1" -v "$ROOT/ops:/repo/ops:ro" -v "$V:/out" -v "$BETA_STATE/certs:/certs:ro" \
    -e NODE_EXTRA_CA_CERTS=/certs/fullchain.pem wahala-validate-driver:local node /repo/ops/hosted/guest-flow.mjs "$@" 2>&1 | grep -v "onMessage() not registered\|\[Colyseus" | tee -a "$REPORT"
  return "${PIPESTATUS[0]}"
}
firstcode() { sed -n 1p "$BETA_STATE/secrets/invite_codes"; }
pc() { NODE_EXTRA_CA_CERTS="$BETA_STATE/certs/fullchain.pem" node "$HERE/public-check.mjs" --url "$URL" --http-port "$HPORT" --state "$BETA_STATE" "$@" 2>&1 | tee -a "$REPORT"; return "${PIPESTATUS[0]}"; }
panel() { curl -s --noproxy '*' -b "$V/cj" -H 'x-wahala-panel: 1' -H 'content-type: application/json' "$@"; }

: > "$REPORT"; note "WAHALA hosted verification  $(date -u +%FT%TZ)  commit $(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
step "0. what this machine is"
note "cpus $(nproc), memory $(awk '/MemTotal/ {printf "%d MB", $2/1024}' /proc/meminfo), docker $(docker --version | sed 's/Docker version //; s/,.*//')"
grep -q " $DOMAIN\$" /etc/hosts 2>/dev/null || echo "127.0.0.1 $DOMAIN" >> /etc/hosts 2>/dev/null || note "note: could not add $DOMAIN to /etc/hosts; the host-side checks need it (the driver containers use --add-host)"

step "1. set-up and images"
"$W" doctor >"$V/doctor.log" 2>&1 && ok "doctor passes on this machine" || note "note: doctor reported problems (see $V/doctor.log): $(grep -E '^(FAIL|WARNING)' "$V/doctor.log" | head -n 3 | tr '\n' ';')"
"$W" init --domain "$DOMAIN" --port "$PORT" >"$V/init.log" 2>&1 && ok "init: secrets, ticket key, temporary certificate, hosted settings" || { bad "init"; exit 1; }
sed -i "s/^EDGE_HTTP_PORT=.*/EDGE_HTTP_PORT=$HPORT/; s/^CONTROL_RUMBLE_PORT=.*/CONTROL_RUMBLE_PORT=$BRIDGE/" "$BETA_STATE/beta.env"
printf 'EDGE_BIND=127.0.0.1\n' >> "$BETA_STATE/beta.env"
for v in EDGE_IMAGE POSTGRES_IMAGE NODE_IMAGE; do [ -n "${!v:-}" ] && printf '%s=%s\n' "$v" "${!v}" >> "$BETA_STATE/beta.env"; done  # e.g. a registry mirror when the default one rate-limits
if [ $BUILD -eq 1 ]; then
  "$ROOT/ops/beta/wahala-beta.sh" build >"$V/build.log" 2>&1 && ok "docker build: match server + platform" || { bad "docker build (see $V/build.log)"; tail -n 15 "$V/build.log"; exit 1; }
  args=(); [ -n "${EXTRA_CA_DIR:-}" ] && args+=(--build-context "extra-ca=$EXTRA_CA_DIR")
  docker build "${args[@]}" -f "$ROOT/ops/beta/Dockerfile.validate" -t wahala-validate-driver:local "$ROOT" >"$V/build-driver.log" 2>&1 && ok "docker build: verification driver" || { bad "driver image (see $V/build-driver.log)"; exit 1; }
fi
for i in wahala-rumble-server wahala-player-platform; do expect "$i runs as an unprivileged user" 1000 "$(docker run --rm --entrypoint id "$i:local" -u)"; done
# always rebuilt unless --skip-build: an old dist-beta would validate yesterday's page
if [ $BUILD -eq 0 ] && [ -s "$ROOT/dist-beta/index.html" ] && grep -q "$DOMAIN:$PORT" -r "$ROOT/dist-beta/assets" 2>/dev/null; then ok "the beta page for $DOMAIN is already built"
else (cd "$ROOT" && BETA_DOMAIN="$DOMAIN" BETA_TLS_PORT="$PORT" npm run build:beta -- --allow-local >"$V/build-web.log" 2>&1) && ok "the beta page is built for $DOMAIN" || { bad "build:beta (see $V/build-web.log)"; exit 1; }; fi

step "2. start the hosted stack"
"$W" up >"$V/up.log" 2>&1 && ok "up: db -> migrate -> platform / match server -> edge, bridge, backup, monitor" || { bad "up"; tail -n 12 "$V/up.log"; exit 1; }
expect "migrations ran to the current schema" "$(ls "$ROOT/player-platform/migrations" | grep -c '\.sql$')" "$(dc exec -T db psql -U wahala -d wahala -Atc 'select count(*) from schema_migrations' | tr -d '\r')"
pub="$(docker ps --filter "label=com.docker.compose.project=$BETA_PROJECT" --format '{{.Names}} {{.Ports}}' | grep -E '0\.0\.0\.0|127\.0\.0\.1' | grep -vE 'edge|control-bridge' || true)"
[ -z "$pub" ] && ok "only the edge (and the loopback-only control bridge) publish a port; database, match server, platform, monitor are private" || bad "unexpected published ports: $pub"
expect "the control bridge listens on the loopback only" "127.0.0.1" "$(docker port "$BETA_PROJECT-control-bridge-1" 8090/tcp | head -n 1 | cut -d: -f1)"
mem="$(docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}' "$BETA_PROJECT-rumble-1")"; note "rumble limits (bytes, nano-cpus): $mem"

step "3. the public face (real TLS, from outside the containers)"
pc >/dev/null && ok "public self-check: page, headers, hidden admin/control/metrics paths, CORS, redirect, no secret in the page" || bad "public self-check (see lines above)"
expect "rumble /ready answers inside the network" 200 "$(docker exec "$BETA_PROJECT-rumble-1" node -e "fetch('http://127.0.0.1:2567/ready').then(r=>console.log(r.status))")"
expect "platform /ready answers inside the network" 200 "$(docker exec "$BETA_PROJECT-platform-1" node -e "fetch('http://127.0.0.1:4567/ready').then(r=>console.log(r.status))" 2>/dev/null || echo na)"

step "4. who may enter"
"$W" access link >/dev/null 2>&1; drv admit --url "$URL" --expect code --invite "$(firstcode)" >/dev/null && ok "link/invite mode: no code or a wrong code is refused, a right code is accepted" || bad "admission in code mode"
"$W" access open >/dev/null 2>&1; drv admit --url "$URL" --expect open >/dev/null && ok "open mode: a nickname alone creates a guest" || bad "admission in open mode"
"$W" access link >/dev/null 2>&1

if node -e "require('playwright')" 2>/dev/null; then  # from the repository or NODE_PATH; phone-check.mjs resolves it the same way
  node "$HERE/phone-check.mjs" --url "$URL" --code "$(firstcode)" --shots "$V/phone" --insecure 2>&1 | tee -a "$REPORT"
  [ "${PIPESTATUS[0]}" -eq 0 ] && ok "a real browser at phone size: join link, Quick Match, recovery on a second phone, a casual match on screen" || bad "phone check (see lines above, pictures in $V/phone)"
else note "NOT TESTED: the page in a real browser (Playwright is not installed here)"; fi

step "5. the secured Control Centre (on the server's loopback) and its HTTPS sign-in for a phone"
APORT=${VALIDATE_ADMIN_PORT:-18444}
"$W" admin-web enable --port "$APORT" >/dev/null 2>&1 && ok "admin-web enable (port $APORT)" || bad "admin-web enable"
getcred() { printf '%s' "$1" | sed -n "s/^  $2 *//p" | tr -d ' '; }
OWNER_OUT="$("$W" admin-web add founder 2>&1)"; VIEW_OUT="$("$W" admin-web add watcher --role viewer 2>&1)"
OWNER="founder:$(getcred "$OWNER_OUT" Password):$(getcred "$OWNER_OUT" 'Authenticator key')"; VIEWER="watcher:$(getcred "$VIEW_OUT" Password):$(getcred "$VIEW_OUT" 'Authenticator key')"
case "$OWNER" in founder:??*-*:??*) ok "admin-web add: a generated password and authenticator key were shown once";; *) bad "admin-web add output";; esac
expect "the admin file is private (0600)" 600 "$(stat -c %a "$BETA_STATE/secrets/admins.json")"
(PANEL_PORT=$PANEL "$W" panel >"$V/panel.log" 2>&1 & echo $! > "$V/panel.pid"); PANEL_PID="$(cat "$V/panel.pid")"; sleep 5
expect "the panel refuses a request without its token" 401 "$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PANEL/api/state")"
curl -s --noproxy '*' -c "$V/cj" -o /dev/null "http://127.0.0.1:$PANEL/?k=$(cat "$BETA_STATE/secrets/panel_token")"
expect "the panel refuses a foreign Host header (421)" 421 "$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' -H 'Host: evil.example' -b "$V/cj" "http://127.0.0.1:$PANEL/api/state")"
expect "with its token the panel answers and says it is hosted" hosted "$(panel "http://127.0.0.1:$PANEL/api/state" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).infra.mode))")"
expect "the panel's token never appears in the panel's log" 0 "$(grep -c "$(cat "$BETA_STATE/secrets/panel_token")" "$V/panel.log")"
cc="$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' "http://127.0.0.1:$BRIDGE/control/v1/state")"; expect "the match server's control plane needs its bearer token (bridge, no token)" 401 "$cc"
expect "and answers with it" 200 "$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $(cat "$BETA_STATE/secrets/rumble_control_token")" "http://127.0.0.1:$BRIDGE/control/v1/state")"
NODE_EXTRA_CA_CERTS="$BETA_STATE/certs/fullchain.pem" node "$HERE/admin-check.mjs" --url "https://$DOMAIN:$APORT" --owner "$OWNER" --viewer "$VIEWER" --wrong-host evil.example 2>&1 | tee -a "$REPORT" >/dev/null; [ "${PIPESTATUS[0]}" = 0 ] && ok "HTTPS admin entry (real TLS, real panel): sign-in needs password + one-time code, generic refusals, token never shown, Origin and role rules, sign-out" || bad "HTTPS admin entry (see lines above)"
grep -q '"event":"login_ok"' "$BETA_STATE/logs/admin-audit.ndjson" && ! grep -qF "$(printf '%s' "$OWNER" | cut -d: -f2)" "$BETA_STATE/logs/admin-audit.ndjson" && ok "the audit log records sign-ins and no password" || bad "admin audit log"
expect "the admin port is not the game's port: /login on the public game address is not the sign-in" 0 "$(curl -sk --noproxy '*' "$URL/login" | grep -c 'Authorised administrators')"
# QUICK MATCH: nobody has opened a test, yet a brand-new guest can play (the founder-reported gap). Then an organised test pauses it.
"$W" access open >/dev/null 2>&1
drv quick --url "$URL" --expect open >/dev/null && ok "QUICK MATCH: with NO test opened by anyone, a new guest sees the casual match, gets a ticket for it and joins over wss; a bare join and a party ticket are refused" || bad "quick match flow"
"$W" quick status | grep -q ON && ok "quick match is ON by default in the hosted settings" || bad "quick match status"
panel -X POST "http://127.0.0.1:$PANEL/api/session" -d '{"preset":"connectivity"}' >/dev/null
sleep 4
drv quick --url "$URL" --expect paused >/dev/null && ok "QUICK MATCH pauses while an organised Control Centre test is open (no ticket, 409): the separate tests keep priority" || bad "quick match pause"
drv flow --url "$URL" --invite "$(firstcode)" >/dev/null && ok "guest flow over wss: nickname -> ticket for the open test room -> join -> cut -> fresh ticket -> join again; no ticket of their own, no join without a ticket" || bad "guest flow"
panel -X POST "http://127.0.0.1:$PANEL/api/session/close" -d '{}' >/dev/null
sleep 4
drv quick --url "$URL" --expect open --join false >/dev/null && ok "QUICK MATCH returns by itself once the organised test is closed" || bad "quick match resume"
"$W" access link >/dev/null 2>&1

if [ $SIM -eq 1 ]; then
  step "6. a SIMULATED run driven from the Control Centre (headless clients, one forced drop): proves plumbing and reconnection, NOT human capacity"
  panel -X POST "http://127.0.0.1:$PANEL/api/harness/run" -d '{"preset":"connectivity","dropSeconds":10}' >/dev/null
  for _ in $(seq 1 60); do sleep 5; st="$(panel "http://127.0.0.1:$PANEL/api/state" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log((JSON.parse(s).harness||{}).state))")"; [ "$st" = running ] || break; done
  expect "the simulated run finished" done "$st"
  rj="$(ls -d "$BETA_STATE"/tests/*/ 2>/dev/null | head -n 1)report.json"
  if [ -s "$rj" ]; then
    node -e "const r=JSON.parse(require('fs').readFileSync('$rj','utf8'));console.log('report',r.id,'verdict',r.verdict,'evidence',r.evidence,'drops',r.network?.disconnections?.drops,'reconnects',r.network?.disconnections?.reconnects);process.exit(r.evidence==='simulated'&&r.realHumanAcceptance===false?0:1)" | tee -a "$REPORT" && ok "a report was written, labelled SIMULATED, never counted as human acceptance" || bad "report labelling"
    node -e "const r=JSON.parse(require('fs').readFileSync('$rj','utf8'));const d=(r.network||{}).disconnections||{};process.exit((d.drops??0)>=1&&(d.reconnects??0)>=1?0:1)" && ok "the forced drop was seen and the seat came back (reconnection works through this hosted stack)" || bad "no drop/reconnect recorded"
    note "note: the timing verdict ($(node -e "console.log(JSON.parse(require('fs').readFileSync('$rj','utf8')).verdict)")) belongs to THIS machine, not to a rented server; see docs/ops/HOSTED_BETA.md"
  else bad "no simulated report was written"; fi
fi

step "7. persistence, backup, graceful stop"
drv signup --url "$URL" --out /out/kept.json --invite "$(firstcode)" >/dev/null && ok "a guest account was created" || bad "signup"
"$W" down >/dev/null 2>&1; "$W" up >"$V/up2.log" 2>&1 && ok "stop and start again (the database volume is kept)" || { bad "restart"; tail -n 8 "$V/up2.log"; }
drv refresh --url "$URL" --in /out/kept.json >/dev/null && ok "the guest's session and account survived the restart" || bad "persistence"
[ -s "$(ls "$BETA_STATE"/samples/*.ndjson | head -n 1)" ] && ok "the monitoring record (samples ndjson) is on the persistent state folder" || bad "no samples file"
node -e "const l=require('fs').readFileSync(process.argv[1],'utf8').trim().split('\n').pop();const s=JSON.parse(l);const need=['at','cpuPct','rssMb','loopP99Ms','rooms','humans','stepP99MsMax','drops','reconnections','platform'];process.exit(need.every(k=>k in s)?0:1)" "$(ls "$BETA_STATE"/samples/*.ndjson | head -n 1)" && ok "samples carry cpu, memory, rooms, humans, step time, drops, reconnections and platform figures" || bad "sample fields"
"$W" backup >"$V/backup.log" 2>&1 && ok "backup (pg_dump)" || bad "backup"
"$W" restore-test >"$V/restore.log" 2>&1 && grep -q 'RESTORE TEST PASSED' "$V/restore.log" && ok "restore into a throw-away database passes" || { bad "restore-test"; tail -n 5 "$V/restore.log"; }
docker stop -t 30 "$BETA_PROJECT-rumble-1" >/dev/null 2>&1; expect "the match server stops gracefully (exit 0)" 0 "$(docker inspect -f '{{.State.ExitCode}}' "$BETA_PROJECT-rumble-1")"
docker stop -t 20 "$BETA_PROJECT-platform-1" >/dev/null 2>&1; expect "the platform stops gracefully (exit 0)" 0 "$(docker inspect -f '{{.State.ExitCode}}' "$BETA_PROJECT-platform-1")"
"$W" up >/dev/null 2>&1 && ok "both come back and the stack is healthy again" || bad "restart after stop"

step "8. secrets"
"$W" leaks >"$V/leaks.log" 2>&1 && ok "no secret value in the page, the logs, the saved reports or the container configuration ($(grep -o '[0-9]* item(s) searched for [0-9]* secrets' "$V/leaks.log"))" || { bad "a secret leaked"; cat "$V/leaks.log"; }
"$W" report "$V/report.tar.gz" >/dev/null 2>&1 && ok "the downloadable report archive is written (and passed the secret scan)" || bad "report archive"

note ""; note "$PASS passed, $FAILN failed.   Report: $REPORT"
[ $FAILN -eq 0 ]
