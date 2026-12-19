# WAHALA! City Rumble: multiplayer operations pack

Operations, infrastructure and security work for the existing authoritative City Rumble server (Node 22 + Colyseus, 32 fighters, bot filling, 30 s reconnection). The pack itself changes nothing in the simulation, netcode or the Pages workflow. (On `claude/wahala-final-private-beta-v1` it is combined with the match-server ticket integration and the private-beta client: see [../FINAL_INTEGRATION.md](../FINAL_INTEGRATION.md).) Nothing was bought, provisioned, deployed, merged or made public.

Based on `claude/wahala-stitch-uiux-v1` @ `f7cf2ae` (the newest server line: LAN support, identity rules, soak harness, shutdown check). The older `claude/wahala-city-rumble-online-30w0rm` line diverged; it is not merged here.

## Private beta on one server (start here for the hosted beta)

| Doc | Answers |
| --- | --- |
| [BETA_HANDBOOK.md](BETA_HANDBOOK.md) | **The founder's runbook**: what to rent, exact commands, certificate, invites, backups, updates, rotation, shutting it all down |
| [BETA_READINESS.md](BETA_READINESS.md) | The readiness matrix (IMPLEMENTED / TESTED / MISSING / BLOCKED / DEFERRED) and the verdict |
| [BETA_LOAD_RESULTS.md](BETA_LOAD_RESULTS.md) | Load and soak evidence on the deployed stack, and the initial concurrency cap |
| [BETA_SECURITY_AND_RECOVERY.md](BETA_SECURITY_AND_RECOVERY.md) | Abuse tests, defects found, backup and restore drill |
| [BETA_INTEGRATION_HANDOFF.md](BETA_INTEGRATION_HANDOFF.md) | What was connected between the match server, client and platform, and where it lives |
| [BETA_FRONTEND.md](BETA_FRONTEND.md) | The private-beta client: build, hosting, origins, and what protects every entry point |
| [BETA_FOUNDER_TESTING.md](BETA_FOUNDER_TESTING.md) | The two founder procedures: same-Wi-Fi with two phones, and the hosted supervised beta |
| [BETA_TUNNEL_TESTING.md](BETA_TUNNEL_TESTING.md) | **Free remote test from the founder's MacBook** through a Cloudflare Quick Tunnel: one command, private links, what was and was not tested |
| [CONTROL_CENTRE.md](CONTROL_CENTRE.md) | **Founder's testing Control Centre**: five capacity presets (2 / 4 / 8 / 16 / 32 humans of 32), controlled lobby, live monitoring, per-test reports (PASS / WARNING / FAIL / INCOMPLETE), headless simulated-client harness; local only |

## Hosted beta: always-on, without the founder's laptop (branch `claude/wahala-hosted-beta-foundation-v1`)

| Doc | Answers |
| --- | --- |
| [HOSTED_BETA.md](HOSTED_BETA.md) | **The runbook**: architecture, what to rent, first start, running a test from the Control Centre over SSH, migrations/backups/restore, restarts, limits, what was and was not verified |
| [HOSTED_PROVIDERS.md](HOSTED_PROVIDERS.md) | Provider comparison with sleeping / cold-start / bandwidth / memory / connection limits, honest costs, the recommendation |
| [HOSTED_QUICK_MATCH.md](HOSTED_QUICK_MATCH.md) | **Quick Match**: a casual match guests can join whenever the server is running, with caps, rate limits, zero XP, paused during organised tests |
| [HOSTED_ADMIN_ACCESS.md](HOSTED_ADMIN_ACCESS.md) | **Manage tests from a phone over HTTPS**: password + authenticator code, roles, lockouts, audit log; the SSH tunnel stays as the fallback |
| [HOSTED_GUEST_ACCESS.md](HOSTED_GUEST_ACCESS.md) | Open the site, choose a nickname, join, play: admission modes, caps, threat model |
| [HOSTED_MONITORING.md](HOSTED_MONITORING.md) | What is recorded, persistent reports, the hosted Control Centre |
| [HOSTED_SECURITY.md](HOSTED_SECURITY.md) | What is public, admin separation, secrets, findings and limits |
| [DEPENDENCY_SECURITY.md](DEPENDENCY_SECURITY.md) | The 12 reported vulnerabilities: exploitable vs not, fixes, what remains |
| [HOSTED_VALIDATION.md](HOSTED_VALIDATION.md) | Commands run, results, and what could not be verified |

Tooling: `ops/hosted/wahala-hosted.sh` (operator command), `ops/hosted/compose.hosted.yml` (overlay), `ops/hosted/validate-hosted.sh` (real-Docker verification), `ops/hosted/guest-flow.mjs`, `ops/hosted/public-check.mjs`, `ops/hosted/leak-check.mjs`, `ops/hosted/pull-backups.sh`, `scripts/hosted/control-centre.mjs`.

Tooling: `ops/beta/wahala-beta.sh` (one operator command), `ops/beta/compose.yml`, `ops/beta/validate.sh` (real-Docker verification), `ops/beta/load.sh` (load and soak). The rest of this pack is the match server's own operations material the beta builds on.

## Read in this order

| Doc | Answers |
| --- | --- |
| [CONSOLIDATION.md](CONSOLIDATION.md) | Which Ops branch files were selected and rejected, and why |
| [RELEASE_GATES.md](RELEASE_GATES.md) | **Go / no-go** for public backend hosting; essential vs later |
| [VALIDATION_STATUS.md](VALIDATION_STATUS.md) | What was proven here, what was not, what needs hosting and real phones |
| [AUDIT.md](AUDIT.md) | Findings F1-F12 on the server bundle, with evidence and who owns each fix |
| [LOCAL_LAPTOP.md](LOCAL_LAPTOP.md) | Laptop + same-Wi-Fi phones, and the container option (validated) |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Container, edge, environment, and the later runbook (not executed) |
| [SECRETS.md](SECRETS.md) | What is secret, where it lives, rules |
| [HOSTING_ARCHITECTURE.md](HOSTING_ARCHITECTURE.md) | HTTPS/WSS model with GitHub Pages as the frontend |
| [HOSTING_COSTS.md](HOSTING_COSTS.md) | Regions, Nigerian latency evidence, sourced costs (with what could not be verified) |
| [CAPACITY.md](CAPACITY.md) | 32-human and bot-heavy rooms per core / per VM |
| [MONITORING.md](MONITORING.md) | Health, metrics, lifecycle, error reporting, alerts |
| [SECURITY_CHECKLIST.md](SECURITY_CHECKLIST.md) | Guest names, room flooding, DoS, reconnection |

## Tooling (all under `ops/`)

| Path | What it is |
| --- | --- |
| `ops/scripts/validate-local.sh` | **One command** that re-proves the local setup (image build, reproducible bundle, hardened container, TLS edge, smoke, flood limits, secrets tripwire) |
| `ops/docker/Dockerfile` (+ `.dockerignore`) | Reproducible build of the single-file bundle inside the build; non-root; health check |
| `ops/compose/compose.local.yml`, `compose.edge.yml` | Laptop backend only / production-shaped nginx + server |
| `ops/edge/nginx.conf`, `allow.conf` | TLS, WebSocket proxy, per-IP limits, `/metrics` hidden, optional IP allowlist |
| `ops/env/*.example` | Configuration templates (filled copies are git-ignored) |
| `ops/scripts/smoke.mjs` | Functional checks of any server/edge you run |
| `ops/scripts/abuse-probe.mjs` | create / connection / started-room flood measurements (local targets only by default) |
| `ops/scripts/check-secrets.sh`, `gen-dev-cert.sh` | Secrets tripwire; self-signed cert for local TLS |
| `ops/monitoring/` | Alert rules (unit-tested), poller/webhook, Prometheus text converter |
| `ops/latency/index.html` | Phone page that measures RTT to candidate regions: **the cheapest way to get real Nigerian evidence** |

## The honest summary

- The local setup works and is repeatable. The server image builds, is bit-identical to the host bundle, runs hardened, stops gracefully; the TLS edge carries the real protocol over `wss://`; the edge cuts a single-address room-creation flood from 1 500 successes to 4-31.
- **Public backend hosting is a NO-GO today**, for reasons the edge cannot fix: no global cap on running bot-filled rooms (one guest can saturate a core with 3-4 started rooms, F3), `/metrics` open unless a token is set (F1, mitigated at the edge), and no real-phone or real-Nigerian-network evidence. A **supervised private test** on one small VM is a GO once the founder approves the cost and the gates in RELEASE_GATES.md section 2 are met.
- Simulated clients, emulated networks and software-rendered browsers prove protocol and capacity behaviour. They do not prove phone performance, radio behaviour or battery.
