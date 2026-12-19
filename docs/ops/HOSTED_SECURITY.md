# Hosted beta: security model and findings

Scope: the hosted profile (`ops/hosted/`, `ops/edge/nginx.hosted.conf`, the guest-access changes). The underlying stack's own abuse tests and findings are in `BETA_SECURITY_AND_RECOVERY.md` and are unchanged. Dependencies: `DEPENDENCY_SECURITY.md`.

## What is exposed to the internet

Exactly one thing: the **edge** (nginx) on ports 80 (redirect + certificate challenge) and 443. Behind it, on internal Docker networks, with no published port: PostgreSQL, the platform, the match server, the monitor, the backup job. The only other published port is the control bridge on the **host's loopback** (`127.0.0.1:18090`), which nothing outside the machine can reach. Verified by `validate-hosted.sh` (published-port inspection) and by `wahala-hosted.sh check` (from outside).

| Path at the public address | Answer |
| --- | --- |
| `/`, `/assets/…` | the beta page (static, immutable cache for hashed assets; unknown paths fall back to the page) |
| `/v1/…`, `/.well-known/jwks.json`, `/platform-health` | the player platform (rate-limited per address) |
| WebSocket upgrade, `/matchmake/…`, `/health` | the match server (origin allow-list, ticket required, connection and rate guards) |
| `/control/`, `/admin/`, `/internal/`, `/metrics`, `/ready`, `/debug`, `/api/state` etc. | **404** (the route does not exist: a guessed admin token still gets 404, not 401) |

## Admin separation

| Capability | How it is reached | Protected by |
| --- | --- | --- |
| Open rooms, start/stop matches, kick, simulated runs, reports | Control Centre on the server's `127.0.0.1:18077`, through an SSH tunnel | SSH login + panel token (random, 0600) + loopback Host + same-origin + `x-wahala-panel` header |
| The match server's control plane | `rumble` port 2568, internal network only, bridged to host loopback | bearer `rumble_control_token` checked by the match server itself; the bridge holds no secret |
| Platform admin API (restrictions, reports) | internal network and `127.0.0.1` via `wahala-hosted.sh admin` | `admin_token` secret file; edge answers 404 |
| Metrics | internal network | `*_metrics_token` secrets |

A guest, a join link or the public page can never reach any of these.

## Secrets

All server secrets are files under `ops/hosted/state/secrets/` (admin, panel, metrics, control, DB password, match-server shared secret, the Ed25519 ticket **private** key, invite codes, simulated-client code), mounted read-only into the one container that needs each and **never** put in environment variables, image layers, the page or the logs. The folder is mode 0700; files are readable inside containers by their unprivileged users.

**Verified** by `ops/hosted/leak-check.mjs` (run by `wahala-hosted.sh leaks` and in the validation): for every secret it searches plain, base64 and PEM-body forms across the built page, saved reports and monitor samples, container logs and `docker inspect` output — in the rehearsal: 299 items, 11 secrets, 0 leaks. The check was shown to detect a planted value (unit test). The public check also scans the served page and each script/style file it references. The beta page build refuses to include a non-public endpoint or secret-shaped value (`build-guard`).

## Findings on the way (fixed or documented)

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| H1 | A guest could request a ticket for **their own** party room, consuming one of the two playing-room slots: in an open-signup beta that lets strangers use up capacity | medium | **fixed**: `PLATFORM_TICKET_SCOPE=test-session` (hosted default) restricts tickets to the founder-opened test room; invalid values fail the config check |
| H2 | Open mode had no global sign-up bound (only per-address) | medium | **fixed**: `PLATFORM_GUEST_HOURLY_CAP`, refused invites do not spend it |
| H3 | A join code had to be typed; a typed shared code leaks easily into screenshots | low | **mitigated**: join links carry the code in the URL fragment, which browsers never send to a server, and the page removes it from the address bar after reading it |
| H4 | Root dependencies: 2 critical + 10 moderate advisories | critical (dev tooling) | **fixed** (0 left), details in `DEPENDENCY_SECURITY.md` |
| H5 | Match server dependency advisories in Colyseus's optional auth tree | low–moderate | **documented, not exploitable**: not in the shipped bundle |
| H6 | The monitor wrote nothing durable | operational | **fixed**: persistent sample file, 30 days, 0600 |
| H7 | No readiness endpoint to separate "alive" from "draining" | operational | **added** `GET /ready` on the match server (503 while shutting down) |
| H8 | The Vite dev server (`npm run dev:online`) is vulnerable to the (patched) RCE class when exposed to a network | dev only | **documented**: never expose a dev server; the hosted stack never runs one |

## Not done / limits

- **TLS certificate**: the real Let's Encrypt flow (`cert`) is the existing, previously validated tool but could not be run here (no public domain). The rehearsal used the temporary self-signed certificate; every public check ran over real TLS with it, HSTS on.
- **No CSP header** is set on the beta page: the game's WebAssembly and worker needs were not re-verified, and a wrong CSP would break the game. Other headers are set (`nosniff`, `no-referrer`, `X-Frame-Options: DENY`, HSTS). Adding a measured CSP is a sensible next hardening step.
- **Open mode is not abuse-proof** (see `HOSTED_GUEST_ACCESS.md`): it is bounded, not prevented.
- No WAF or DDoS protection: a volumetric attack on a single VPS will take it offline. A free Cloudflare proxy in front can absorb some; the stack needs no change but WebSocket behaviour through it was not tested here.
- The server's SSH, firewall and OS patching belong to whoever rents it: allow only 22 (ideally key-only), 80 and 443; enable unattended security updates; keep `ufw`/the provider firewall on.
