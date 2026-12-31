#!/usr/bin/env bash
# WAHALA! HOSTED beta: the operator tool (docs/ops/HOSTED_BETA.md). It adds the hosted profile on top of the validated private-beta tool
# (ops/beta/wahala-beta.sh, which it calls for everything that is the same): the beta client page on the same address, the admission modes
# (open guests / join link / typed invite), the Control Centre over SSH, a persistent monitoring record, and public self-checks.
# It only calls docker, docker compose, node and the beta tool; it never edits the system outside this repository's ops/hosted/state folder.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
BETA="$ROOT/ops/beta/wahala-beta.sh"
export BETA_STATE="${BETA_STATE:-$HERE/state}"
export BETA_PROJECT="${BETA_PROJECT:-wahala-hosted}"
export BETA_OVERLAY="$HERE/compose.hosted.yml"
export GAME_DIST="${GAME_DIST:-$ROOT/dist-beta}"
export BETA_UID="${BETA_UID:-$(id -u)}" BETA_GID="${BETA_GID:-$(id -g)}"
ENVFILE="$BETA_STATE/beta.env"
PANEL_PORT="${PANEL_PORT:-18077}"
say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
dc() { docker compose -p "$BETA_PROJECT" -f "$ROOT/ops/beta/compose.yml" -f "$BETA_OVERLAY" --env-file "$ENVFILE" "$@"; }
need_init() { [ -f "$ENVFILE" ] && [ -f "$BETA_STATE/secrets/rumble_control_token" ] || die "not set up yet. Run:  ops/hosted/wahala-hosted.sh init --domain beta.example.com"; }
getenv_() { grep -E "^$1=" "$ENVFILE" 2>/dev/null | tail -1 | cut -d= -f2-; }
setenv_() { # setenv_ KEY VALUE: replace the line (or append it); the file keeps its mode
  local k="$1" v="$2"
  if grep -qE "^$k=" "$ENVFILE"; then sed -i "s|^$k=.*|$k=$v|" "$ENVFILE"; else printf '%s=%s\n' "$k" "$v" >> "$ENVFILE"; fi
}
site_url() { getenv_ PUBLIC_WEB_URL; }

usage() { cat <<'U'
WAHALA! hosted beta: operator commands  (everything else of the validated beta tool also works: see `ops/beta/wahala-beta.sh help`)

  doctor                                 check this server before anything is started (docker, compose, memory, cpu, disk, clock, ports)
  init --domain NAME [--port N]          first-time set-up for https://NAME (secrets, temporary certificate, hosted settings). --port for a local rehearsal
  build-web [--native]                   build the beta client page (dist-beta/) for this domain: in Docker (default) or with the Node on this machine
  up | down | status | logs [svc]        start / stop / look (players' data stays on `down`)
  access [open|link|invite|status]       who may enter:  open = nickname only;  link = a join link with a hidden code;  invite = players type a code
  quick [on|off|status]                  Quick Match: one always-open casual lobby so guests can play without you opening a test (on by default)
  rooms [on|off|status]                  private rooms: may players open their own room and share its code? (off by default; needs access link or invite)
  career [on|off|status]                 Career XP for real matches (off by default; Control Centre tests never pay XP)
  lockout [balanced|baseline|status]     close-attack lockout of Squad Skirmish / Hold the Junction; baseline is the rollback
  link new|list|revoke CODE              join links (access link): make one, show them, withdraw one
  panel [--show-link]                    start the Control Centre on THIS server's loopback (SSH tunnel) and, if switched on, its HTTPS sign-in for a phone
  admin-web enable|disable|status        the phone entry: https://YOUR-DOMAIN:8444/ with a generated password + authenticator code (docs/ops/HOSTED_ADMIN_ACCESS.md)
  admin-web add NAME [--role viewer]     create a web administrator (password and authenticator key are shown ONCE);  reset NAME | remove NAME | list | log [N]
  check [--url URL] [--insecure]         from outside: the page, health, and proof that admin / control / metrics paths do not exist publicly
  leaks                                  prove no secret of this server is in the client page, the logs or the saved reports
  report [FILE]                          one downloadable archive: monitoring samples, test reports, status (never secrets)
  backup | backups | restore-test | restore FILE --yes | update | rollback | cert | cert-renew | rotate NAME | psql | admin   (the beta tool's, unchanged)
  validate                               the hosted verification on a throw-away copy (ops/hosted/validate-hosted.sh)
  destroy --yes                          remove containers and the database volume (backups and secrets stay)
U
}

BAD=0
ok_() { say "ok       $*"; }
warn_() { say "WARNING  $*"; }
fail_() { say "FAIL     $*"; BAD=1; }
cmd_doctor() {
  have docker && ok_ "docker $(docker --version | sed 's/Docker version //; s/,.*//')" || fail_ "docker is not installed"
  if docker compose version >/dev/null 2>&1; then
    local v; v="$(docker compose version --short | sed 's/^v//')"
    [ "$(printf '%s\n2.24.0\n' "$v" | sort -V | head -1)" = "2.24.0" ] && ok_ "docker compose $v" || fail_ "docker compose $v is older than 2.24 (the hosted files use !override)"
  else fail_ "the docker compose plugin is missing (apt-get install docker-compose-v2)"; fi
  docker info >/dev/null 2>&1 && ok_ "the docker daemon answers" || fail_ "the docker daemon is not running or this user may not use it"
  have openssl && ok_ "openssl" || fail_ "openssl is missing"
  have curl && ok_ "curl" || warn_ "curl is missing (the self-checks use it)"
  have node && ok_ "node $(node -v) (needed only for the Control Centre and --native builds)" || warn_ "node is missing: needed for \`panel\` (install Node 22: https://nodejs.org)"
  local mem cpus; mem="$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo 2>/dev/null || echo 0)"; cpus="$(nproc 2>/dev/null || echo 1)"
  [ "$mem" -ge 3500 ] && ok_ "memory ${mem} MB" || { [ "$mem" -ge 1800 ] && warn_ "memory ${mem} MB: below the 4 GB measured; expect to lower RUMBLE_MAX_PLAYING_ROOMS to 1" || fail_ "memory ${mem} MB is too small (2 GB minimum)"; }
  [ "$cpus" -ge 2 ] && ok_ "${cpus} vCPU" || warn_ "1 vCPU: the match server and the rest share it; one match at a time at most"
  local free; free="$(df -Pm "$ROOT" | awk 'NR==2 {print $4}')"; [ "$free" -ge 8000 ] && ok_ "disk free ${free} MB" || { [ "$free" -ge 4000 ] && warn_ "disk free ${free} MB (images + database + backups want 8 GB)" || fail_ "disk free ${free} MB is too small"; }
  if have timedatectl; then timedatectl show -p NTPSynchronized --value 2>/dev/null | grep -qi yes && ok_ "clock is synchronised" || warn_ "clock sync not confirmed (tickets live 2 minutes: a wrong clock breaks joining)"; fi
  for p in 80 443; do (have ss && ss -ltn "sport = :$p" 2>/dev/null | grep -q LISTEN) && warn_ "port $p is already in use here" || ok_ "port $p is free"; done
  [ -d "$ROOT/node_modules" ] || say "note     no node_modules here: fine for the server (images build in Docker); \`panel\` needs: npm ci"
  [ $BAD -eq 0 ] || die "fix the FAIL lines above first"
}

cmd_init() {
  local domain="" port=""
  while [ $# -gt 0 ]; do case "$1" in --domain) domain="$2"; shift 2;; --port) port="$2"; shift 2;; *) die "unknown option $1";; esac; done
  [ -n "$domain" ] || die "--domain is required: the address players open, e.g. beta.yourname.com (it must point at this server)"
  [[ "$domain" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "--domain is a bare host name (no https://, no path)"
  local origin="https://$domain"; [ -n "$port" ] && origin="https://$domain:$port"
  "$BETA" init --origin "$origin" --web-url "$origin" --domain "$domain"
  umask 077
  [ -s "$BETA_STATE/secrets/rumble_control_token" ] || { printf '%s' "$(openssl rand -hex 32)" > "$BETA_STATE/secrets/rumble_control_token"; say "created secret: rumble_control_token"; }
  [ -s "$BETA_STATE/secrets/harness_invite" ] || { printf 'wb-%s' "$(openssl rand -hex 8)" > "$BETA_STATE/secrets/harness_invite"; say "created secret: harness_invite (the Control Centre's simulated clients)"; }
  grep -qxF "$(cat "$BETA_STATE/secrets/harness_invite")" "$BETA_STATE/secrets/invite_codes" || cat "$BETA_STATE/secrets/harness_invite" >> "$BETA_STATE/secrets/invite_codes"
  [ -n "$(tail -c1 "$BETA_STATE/secrets/invite_codes")" ] && printf '\n' >> "$BETA_STATE/secrets/invite_codes"
  mkdir -p "$BETA_STATE/samples" "$BETA_STATE/logs" "$BETA_STATE/tests"; chmod 700 "$BETA_STATE/samples" "$BETA_STATE/logs" "$BETA_STATE/tests"
  chmod 644 "$BETA_STATE"/secrets/*
  chmod 600 "$BETA_STATE/secrets/rumble_control_token" 2>/dev/null || true; chmod 644 "$BETA_STATE/secrets/rumble_control_token"  # read by the match server's user inside its container
  if ! grep -q '^# HOSTED' "$ENVFILE"; then
    sed -i '/^INVITE_ONLY=/d' "$ENVFILE"
    [ -n "$port" ] && sed -i "s|^EDGE_HTTPS_PORT=.*|EDGE_HTTPS_PORT=$port|" "$ENVFILE"
    cat >> "$ENVFILE" <<E
# HOSTED profile (docs/ops/HOSTED_BETA.md). Change admission with:  ops/hosted/wahala-hosted.sh access open|link|invite
INVITE_ONLY=1
PLATFORM_TICKET_SCOPE=test-session
PLATFORM_GUEST_HOURLY_CAP=300
RUMBLE_QUICK_MATCH=1
RUMBLE_QUICK_MAX_HUMANS=16
RUMBLE_QUICK_MAX_PLAYING=1
RUMBLE_QUICK_FILL_SEC=25
RUMBLE_QUICK_DURATION_SEC=180
PLATFORM_CAREER_ENABLED=0
RUMBLE_TEAM_LOCKOUT=balanced
SAMPLE_SECONDS=60
SAMPLES_KEEP_DAYS=30
CONTROL_RUMBLE_PORT=18090
GAME_DIST=$GAME_DIST
WAHALA_COMMIT=$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)
E
  fi
  say ""
  say "Hosted set-up done for $origin. Next:"
  say "  1. ops/hosted/wahala-hosted.sh build-web         (the page players open)"
  say "  2. ops/hosted/wahala-hosted.sh up"
  say "  3. ops/hosted/wahala-hosted.sh cert --domain $domain --email you@example.com   (real certificate; the domain must point here)"
  say "  4. ops/hosted/wahala-hosted.sh access link   (or open)   then   panel"
}

cmd_build_web() {
  need_init
  local domain; domain="$(getenv_ PUBLIC_WEB_URL | sed 's#^https://##; s#:[0-9]*$##')"
  [ -n "$domain" ] || die "PUBLIC_WEB_URL is missing from $ENVFILE"
  local allow=""; case "$(getenv_ PUBLIC_WEB_URL)" in https://localhost*|https://127.*) allow="-- --allow-local";; esac
  if [ "${1:-}" = "--native" ]; then
    have node && have npm || die "node and npm are needed for --native"
    (cd "$ROOT" && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && BETA_DOMAIN="$domain" npm run build:beta $allow)
  else
    say "building the page inside Docker (about 5-10 minutes the first time; nothing is installed on this server)..."
    docker run --rm -v "$ROOT:/repo" -w /repo -e BETA_DOMAIN="$domain" -e npm_config_update_notifier=false node:22-slim \
      sh -c "npm ci --no-audit --no-fund && npm run build:beta $allow && chown -R $(id -u):$(id -g) dist-beta" || die "the page build failed"
  fi
  [ -s "$GAME_DIST/index.html" ] || die "no index.html in $GAME_DIST after the build"
  say "the beta page is in $GAME_DIST (served read-only by the edge; reload nothing: it is picked up at once)"
}

cmd_up() {
  need_init
  [ -s "$GAME_DIST/index.html" ] || die "the beta page is not built: run  ops/hosted/wahala-hosted.sh build-web  first"
  case "$GAME_DIST" in "$ROOT"/*|/*) ;; *) die "GAME_DIST must be an absolute path";; esac
  docker compose version >/dev/null 2>&1 || die "docker compose is missing"
  "$BETA" up
  say "admission right now: $(cmd_access_status)"
}

cmd_access_status() {
  local inv scope cap mode; inv="$(getenv_ INVITE_ONLY)"; scope="$(getenv_ PLATFORM_TICKET_SCOPE)"; cap="$(getenv_ PLATFORM_GUEST_HOURLY_CAP)"
  if [ "$inv" = "0" ]; then mode="OPEN (nickname only, guests capped at ${cap:-0}/hour)"; else mode="CODE REQUIRED ($(grep -vc '^$' "$BETA_STATE/secrets/invite_codes") codes on file, the simulated-clients one included)"; fi
  printf '%s; tickets: %s' "$mode" "${scope:-all}"
}

apply_access() { # recreate only the platform, then wait
  dc up -d --force-recreate platform >/dev/null || die "the platform did not restart: read the logs"
  for _ in $(seq 1 45); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "${BETA_PROJECT}-platform-1" 2>/dev/null)" = healthy ] && return 0; sleep 2
  done; die "the platform is not healthy after the change: ops/hosted/wahala-hosted.sh logs platform"
}

cmd_access() {
  need_init
  case "${1:-status}" in
    status) say "admission: $(cmd_access_status)";;
    open) setenv_ INVITE_ONLY 0; setenv_ PLATFORM_TICKET_SCOPE test-session; [ "$(getenv_ PLATFORM_GUEST_HOURLY_CAP)" != "0" ] || setenv_ PLATFORM_GUEST_HOURLY_CAP 300
          apply_access; say "OPEN: anyone with the address can pick a nickname and play. They can only ever get a ticket for the Quick Match lobby the server keeps open, or for the test room YOU open in the Control Centre (never a room of their own); at most $(getenv_ PLATFORM_GUEST_HOURLY_CAP) new guests an hour in total; per-address limits at the edge and the platform.";;
    link) setenv_ INVITE_ONLY 1; apply_access
          say "LINK: a new guest needs a code, carried inside the join link. Make one:  ops/hosted/wahala-hosted.sh link new";;
    invite) setenv_ INVITE_ONLY 1; apply_access; say "INVITE: players type a code (ops/hosted/wahala-hosted.sh link new prints one too).";;
    *) die "usage: access open | link | invite | status";;
  esac
}

cmd_quick() {
  need_init
  local on; on="$(getenv_ RUMBLE_QUICK_MATCH || true)"
  case "${1:-status}" in
    status) say "Quick Match: $([ "$on" = "1" ] && echo "ON (up to $(getenv_ RUMBLE_QUICK_MAX_HUMANS) humans a match, $(getenv_ RUMBLE_QUICK_MAX_PLAYING) casual match at a time, starts $(getenv_ RUMBLE_QUICK_FILL_SEC)s after the first player, $(getenv_ RUMBLE_QUICK_DURATION_SEC)s long, Career XP $([ "$(getenv_ PLATFORM_CAREER_ENABLED || true)" = "1" ] && echo on || echo off))" || echo OFF)";;
    on|off) local v=0; [ "$1" = on ] && v=1
      setenv_ RUMBLE_QUICK_MATCH "$v"
      for k in MAX_HUMANS:16 MAX_PLAYING:1 FILL_SEC:25 DURATION_SEC:180; do [ -n "$(getenv_ "RUMBLE_QUICK_${k%%:*}" || true)" ] || setenv_ "RUMBLE_QUICK_${k%%:*}" "${k##*:}"; done
      dc up -d --force-recreate rumble >/dev/null || die "the match server did not restart: ops/hosted/wahala-hosted.sh logs rumble"
      say "Quick Match is now $1 (the match server was restarted; a match in progress was ended). It always pauses while a Control Centre test is open.";;
    *) die "usage: quick on | off | status";;
  esac
}

cmd_rooms() { # H1 in docs/ops/HOSTED_SECURITY.md: strangers must never open rooms, so this is refused while anybody may enter
  need_init
  case "${1:-status}" in
    status) say "Private rooms: $([ "$(getenv_ PLATFORM_TICKET_SCOPE)" = "all" ] && echo "ON (a player may open a room and share its code)" || echo OFF)";;
    on) [ "$(getenv_ INVITE_ONLY)" = "1" ] || die "private rooms need a code to enter: run  ops/hosted/wahala-hosted.sh access link  first (with OPEN admission strangers could use up the server's match slots)"
      setenv_ PLATFORM_TICKET_SCOPE all; apply_access; say "Private rooms are ON. They share the server's $(getenv_ RUMBLE_MAX_PLAYING_ROOMS || true) match slots with Quick Match and your organised tests.";;
    off) setenv_ PLATFORM_TICKET_SCOPE test-session; apply_access; say "Private rooms are OFF.";;
    *) die "usage: rooms on | off | status";;
  esac
}

cmd_career() {
  need_init
  case "${1:-status}" in
    status) say "Career XP: $([ "$(getenv_ PLATFORM_CAREER_ENABLED || true)" = "1" ] && echo ON || echo OFF)";;
    on) setenv_ PLATFORM_CAREER_ENABLED 1; apply_access; say "Career XP is ON: a public match pays 100 for a win and 50 otherwise, a private one 50 and 25. Bot-only matches, early quits and Control Centre tests pay nothing.";;
    off) setenv_ PLATFORM_CAREER_ENABLED 0; apply_access; say "Career XP is OFF. XP already earned is kept.";;
    *) die "usage: career on | off | status";;
  esac
}

cmd_lockout() {
  need_init
  case "${1:-status}" in
    status) say "Team-mode lockout: $(getenv_ RUMBLE_TEAM_LOCKOUT || true)";;
    balanced|baseline) setenv_ RUMBLE_TEAM_LOCKOUT "$1"
      dc up -d --force-recreate rumble >/dev/null || die "the match server did not restart: ops/hosted/wahala-hosted.sh logs rumble"
      say "Squad Skirmish and Hold the Junction now use the $1 lockout (the match server was restarted; a match in progress was ended).";;
    *) die "usage: lockout balanced | baseline | status";;
  esac
}

cmd_admin_web() {
  need_init; have node || die "node (22 or newer) is needed"
  local sub="${1:-status}"; shift || true
  local users="$HERE/../../scripts/hosted/admin-users.mjs" port; port="$(getenv_ ADMIN_WEB_PORT || true)"; port="${port:-8444}"
  case "$sub" in
    enable) [ "${1:-}" = "--port" ] && { port="$2"; shift 2; }
      case "$port" in ''|*[!0-9]*) die "the port must be a number";; esac
      setenv_ ADMIN_WEB 1; setenv_ ADMIN_WEB_PORT "$port"
      local subj issr; subj="$(openssl x509 -in "$BETA_STATE/certs/fullchain.pem" -noout -subject 2>/dev/null | sed 's/^subject= *//')"; issr="$(openssl x509 -in "$BETA_STATE/certs/fullchain.pem" -noout -issuer 2>/dev/null | sed 's/^issuer= *//')"
      say "HTTPS admin entry: ON at port $port. It starts with the panel:  ops/hosted/wahala-hosted.sh panel   (or: systemctl restart wahala-control-centre)"
      [ "$(node "$users" --state "$BETA_STATE" list | grep -cE ' (owner|viewer) ')" -gt 0 ] || say "  next: create yourself:  ops/hosted/wahala-hosted.sh admin-web add YOURNAME"
      say "  open TCP port $port in the provider's firewall (the game's 443 is already open; the panel's own 18077 must stay closed)."
      [ -n "$subj" ] && [ "$subj" = "$issr" ] && say "  WARNING: the certificate is still the temporary self-signed one: get the real one first (cert --domain ...), or a phone browser will warn."
      return 0;;
    disable) setenv_ ADMIN_WEB 0; say "HTTPS admin entry: OFF. Restart the panel to close the port. SSH access is unchanged.";;
    status) say "HTTPS admin entry: $([ "$(getenv_ ADMIN_WEB || true)" = "1" ] && echo "ON (port $port)" || echo OFF)"
      node "$users" --state "$BETA_STATE" list; [ -s "$BETA_STATE/logs/admin-audit.ndjson" ] && say "audit log: $BETA_STATE/logs/admin-audit.ndjson ($(wc -l < "$BETA_STATE/logs/admin-audit.ndjson") lines; admin-web log shows the latest)";;
    add|reset|remove|list) node "$users" --state "$BETA_STATE" "$sub" "$@";;
    log) tail -n "${1:-30}" "$BETA_STATE/logs/admin-audit.ndjson" 2>/dev/null || say "no sign-ins recorded yet";;
    *) die "usage: admin-web enable [--port N] | disable | status | add NAME [--role viewer] | reset NAME | remove NAME | list | log [N]";;
  esac
}

cmd_link() {
  need_init
  local f="$BETA_STATE/secrets/invite_codes" sub="${1:-}" code="${2:-}" site; site="$(site_url)"
  case "$sub" in
    new) printf 'wb-%s\n' "$(openssl rand -hex 8)" >> "$f"; chmod 644 "$f"; code="$(tail -1 "$f")"
         [ "$(getenv_ INVITE_ONLY)" = "1" ] || say "note: admission is OPEN right now, so a code is not needed; this link works if you switch to  access link."
         apply_access
         say "join link (give it to ONE group; anyone holding it can create a guest account until you revoke it):"
         say "  $site/#join=$code";;
    list) say "join links (the codes are the part after #join=):"; grep -vxF "$(cat "$BETA_STATE/secrets/harness_invite" 2>/dev/null || echo __none__)" "$f" | grep -v '^$' | sed "s|^|  $site/#join=|";;
    revoke) [ -n "$code" ] || die "usage: link revoke CODE"; grep -qxF "$code" "$f" || die "that code is not in the list"
         [ "$code" != "$(cat "$BETA_STATE/secrets/harness_invite" 2>/dev/null)" ] || die "that is the Control Centre's own code for simulated clients"
         [ "$(grep -vc '^$' "$f")" -gt 2 ] || die "that is the last real code: make a new link first (the file must never be empty while codes are required)"
         grep -vxF "$code" "$f" > "$f.tmp" && mv "$f.tmp" "$f"; chmod 644 "$f"; apply_access
         say "revoked. People who already created their guest account keep it (it is just a nickname); new ones cannot use that link.";;
    *) die "usage: link new | link list | link revoke CODE";;
  esac
}

cmd_panel() {
  need_init; have node || die "node (22 or newer) is needed for the Control Centre"
  [ -d "$ROOT/node_modules" ] || say "note: no node_modules; the Control Centre needs none, it only uses Node itself and docker"
  exec node "$ROOT/scripts/hosted/control-centre.mjs" --state "$BETA_STATE" --project "$BETA_PROJECT" --port "$PANEL_PORT" "$@"
}

cmd_check() {
  need_init
  local url="" insecure=""
  while [ $# -gt 0 ]; do case "$1" in --url) url="$2"; shift 2;; --insecure) insecure=1; shift;; *) die "unknown option $1";; esac; done
  [ -n "$url" ] || url="$(site_url)"
  NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-}" node "$HERE/public-check.mjs" --url "$url" ${insecure:+--insecure} --state "$BETA_STATE"
}

cmd_leaks() { need_init; node "$HERE/leak-check.mjs" --state "$BETA_STATE" --dist "$GAME_DIST" --project "$BETA_PROJECT"; }

cmd_report() {
  need_init
  local out="${1:-$BETA_STATE/hosted-report-$(date -u +%Y%m%dT%H%M%SZ).tar.gz}" tmp; tmp="$(mktemp -d)"
  mkdir -p "$tmp/report"
  [ -d "$BETA_STATE/samples" ] && cp -r "$BETA_STATE/samples" "$tmp/report/samples"
  [ -d "$BETA_STATE/tests" ] && cp -r "$BETA_STATE/tests" "$tmp/report/test-reports"
  { echo "WAHALA hosted beta report $(date -u +%FT%TZ)"; echo "commit: $(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"; echo; echo "admission: $(cmd_access_status)"; echo; dc ps 2>&1 | sed 's/  */ /g'; echo; dc logs --since 24h --no-color monitor 2>/dev/null | grep -v '"level":"ok"' | tail -200; } > "$tmp/report/status.txt" 2>&1 || true
  node "$HERE/leak-check.mjs" --state "$BETA_STATE" --scan "$tmp/report" >/dev/null 2>&1 || { rm -rf "$tmp"; die "a secret value was found in the report: nothing was written (please report this as a bug)"; }
  (umask 077; tar -C "$tmp" -czf "$out" report); rm -rf "$tmp"
  say "report written: $out   (download it with:  scp user@server:$out .)"
}

c="${1:-help}"; shift || true
case "$c" in
  help|-h|--help) usage;;
  doctor) cmd_doctor;;
  init) cmd_init "$@";;
  build-web) cmd_build_web "$@";;
  up) cmd_up;;
  access) cmd_access "$@";;
  admin-web) cmd_admin_web "$@";;
  quick) cmd_quick "$@";;
  rooms) cmd_rooms "$@";;
  career) cmd_career "$@";;
  lockout) cmd_lockout "$@";;
  link) cmd_link "$@";;
  panel) cmd_panel "$@";;
  check) cmd_check "$@";;
  leaks) cmd_leaks;;
  report) cmd_report "$@";;
  validate) exec "$HERE/validate-hosted.sh" "$@";;
  down|status|logs|backup|backups|restore-test|restore|update|rollback|cert|cert-renew|rotate|psql|admin|destroy|build) exec "$BETA" "$c" "$@";;
  *) usage; exit 2;;
esac
