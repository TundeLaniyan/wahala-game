# Hosted beta: what was run, what passed, what could not be verified

Branch `claude/wahala-hosted-beta-foundation-v1`, built from `claude/wahala-mac-first-test-v1` @ `364f1a46` (the common parent of the team-combat experiment and Career Stage B; neither is merged here). Run on a Linux sandbox (4 vCPU, 16 GB, Docker 29.9 with the `vfs` storage driver started by hand, outbound traffic through a TLS-inspecting proxy, Docker Hub rate-limited so `postgres:16`/`node:22-slim` came from `mirror.gcr.io` and the edge used `nginx:1.27-alpine`; none of that changes the stack's behaviour).

## Commands and results

| Check | Result |
| --- | --- |
| `ops/hosted/validate-hosted.sh --skip-build` (real images, real edge with TLS on a rehearsal host name, the secured Control Centre, 36 assertions) | **36 passed, 0 failed** (full output below) |
| `ops/beta/validate.sh --quick --no-build` (the pre-existing private-beta regression on this branch) | **230 passed, 1 failed**: the one failure was a stale assertion that expected 6 migrations when the base already has 7 (`0007_test_sessions.sql`); fixed in this branch (it now counts the files). Everything else of the base stack, including database kill/restart, platform outage, rollback and backup/restore, passes |
| Root `npx vitest run` (whole unit suite) | **367 files, 5719 tests passed** (1 file / 11 tests skipped by design) |
| `server/` `npx vitest run` | **33 files, 348 tests passed** (includes the new `/ready` test; an earlier run under CPU contention had one timing flake in `harness.integration.test.ts`, which passed alone and in this run) |
| `player-platform/` `npx vitest run` | **18 files, 210 tests passed** (includes `hosted-guest.test.ts`: ticket scope, global guest cap, config typos) |
| `tests/ops/hosted.test.ts` (sample shape, secret matcher, launcher helpers, edge and compose invariants) | 24 tests passed |
| `npx tsc --noEmit`, `npx eslint .`, `server` typecheck | clean |
| `npm run check:static` (the **public** GitHub Pages build) | passed: no socket / WebRTC / microphone code, no online chunks, no endpoint or private address in `dist` |
| `npm audit` root / `player-platform` / `server` | 0 / 0 / 9 (none of the 9 shipped; see `DEPENDENCY_SECURITY.md`) |

CI of the team experiment `11454a6a` and the GitHub Pages workflows were **not** touched, re-run or changed.

## CI of the team experiment `claude/wahala-team-combat-experiment-v1` @ `11454a6a`

Read from GitHub (run 50300604612, event `push`, attempt 1): **run conclusion `failure`, but every required job passed**: typecheck and lint, unit tests (all shards), server tests, production build, browser e2e shards 1-14, e2e report, the CI gate, release checks (the publish jobs were skipped as designed). The single failing job is **"Online e2e (two browsers, not required)"**: `e2e/rumble-online.spec.ts:109` ("two real browsers: room by invite code, 32-fighter match with bots, touch, reconnect, identical results") failed at line 180 with `TypeError: Cannot read properties of null (reading 'x')` (the `stick-zone` bounding box was null) right after the guest's reconnection. The server side of that run was healthy (loop max 171.9 ms, at most 4 dropped ticks, CPU max 66 % on 4 pinned CPUs). The same test with the same symptom is already recorded as a known risk on the base branch (`docs/ops/VALIDATION_STATUS.md`, CI run 372), so it is **not attributable to the team-combat rules**; but a reconnect-UI race in the client is not ruled out and should be looked at once, not by re-running CI. The experiment was not altered and CI was not re-triggered.

## What `validate-hosted.sh` proves (and does not)

Proves, on a throw-away copy of the exact hosted stack:

- images build and run unprivileged; migrations to the current schema; only the edge and the loopback-only bridge publish ports;
- over real TLS from outside the containers: the page, HSTS and nosniff, `/health` and `/platform-health`, the public key set without a private part, **404** for `/metrics /ready /debug /admin/ /internal/ /control/`, no answer for the Control Centre's API paths, a guessed admin token gets 404, CORS refuses a foreign origin, http redirects to https, no secret value in the page or its 9 scripts;
- admission: code mode refuses no code and a wrong code and accepts the right one; open mode accepts a nickname alone;
- guest flow over `wss://` with the same SDK as the game: nickname → account → ticket for the open test room → join; a guest cannot get a ticket for a room of their own (403); joining without a ticket is refused; a forced network cut is noticed; a fresh ticket joins again;
- the Control Centre in hosted mode: no token 401, foreign Host 421, with the token it reports `mode: hosted`, its token is not in its log; the match server's control plane refuses without its bearer token and answers with it;
- a Control-Centre-driven **simulated** run (headless clients, one forced drop): report written, labelled SIMULATED, never counted as human acceptance, the drop recorded and the seat reconnected (1 of 1);
- persistence: a guest session created before `down`/`up` still refreshes after; the monitoring sample file persists and has the expected fields; backup and restore-test pass; the match server and the platform stop with exit code 0 and come back healthy;
- no secret (11 of them, plain/base64/PEM form) in 299 searched items: the page, logs, saved reports, container configuration and the downloadable report archive.

Does **not** prove, and cannot from here:

- a real domain, a real Let's Encrypt certificate (`cert` is the earlier, separately validated tool);
- a rented machine's speed. **The simulated run's timing verdict was FAIL on this sandbox** (step time p99 38 ms against a 16 ms budget, 1 dropped tick, tick rate low point 56 Hz, container capped at 1 core, nested Docker on shared CPUs, other work on the host). That is why `HOSTED_BETA.md` says the first real session on the rented machine is the capacity measurement. I did not compare against the base branch under identical conditions, so I cannot say how much of the figure is the sandbox and how much (if any) is the branch: the changes to the match server are one HTTP route and one variable move, and the monitor's sampling is a separate container;
- human capacity of any size, phones, or Nigerian mobile networks. **Synthetic load is not human capacity verification.**
- Career XP: the code is not in this branch, so there is nothing to disable; when merged, its flags must be off in capacity tests.

## Full `validate-hosted.sh` output (36 passed, 0 failed)

```text
WAHALA hosted verification  2026-12-19T05:09:06Z  commit 364f1a46

== 0. what this machine is
cpus 4, memory 16087 MB, docker 29.9.3

== 1. set-up and images
PASS  doctor passes on this machine
PASS  init: secrets, ticket key, temporary certificate, hosted settings
PASS  wahala-rumble-server runs as an unprivileged user
PASS  wahala-player-platform runs as an unprivileged user
PASS  the beta page for rehearsal.wahala.test is already built

== 2. start the hosted stack
PASS  up: db -> migrate -> platform / match server -> edge, bridge, backup, monitor
PASS  migrations ran to the current schema
PASS  only the edge (and the loopback-only control bridge) publish a port; database, match server, platform, monitor are private
PASS  the control bridge listens on the loopback only
rumble limits (bytes, nano-cpus): 1073741824 1000000000

== 3. the public face (real TLS, from outside the containers)
PASS  the page is served (200, HTML)  (status 200)
PASS  HSTS header on the page
PASS  nosniff header on the page
PASS  no server version is announced
PASS  match server liveness /health
PASS  platform liveness /platform-health
PASS  ticket public keys are published and carry no private part
PASS  GET /metrics does not exist publicly  (status 404)
PASS  GET /ready does not exist publicly  (status 404)
PASS  GET /debug does not exist publicly  (status 404)
PASS  GET /debug/anything does not exist publicly  (status 404)
PASS  GET /admin/v1/reports does not exist publicly  (status 404)
PASS  POST /admin/v1/restrictions does not exist publicly  (status 404)
PASS  GET /internal/v1/matches does not exist publicly  (status 404)
PASS  POST /internal/v1/test-sessions does not exist publicly  (status 404)
PASS  GET /control/v1/session does not exist publicly  (status 404)
PASS  POST /control/v1/session does not exist publicly  (status 404)
PASS  GET /control/v1/presets does not exist publicly  (status 404)
PASS  /api/state (Control Centre) is not served publicly: no API answer  (status 200)
PASS  /api/tests (Control Centre) is not served publicly: no API answer  (status 200)
PASS  /__panel (Control Centre) is not served publicly: no API answer  (status 200)
PASS  a guessed admin token still gets 404, not 401 (the route does not exist)  (status 404)
PASS  a plain request to a realtime address leaks no game-server answer  (status 200)
PASS  another website origin is not allowed by CORS
PASS  plain http redirects to https  (status 308)
PASS  the page and its 9 script/style files contain no secret value

PUBLIC CHECK: all passed
PASS  public self-check: page, headers, hidden admin/control/metrics paths, CORS, redirect, no secret in the page
PASS  rumble /ready answers inside the network
PASS  platform /ready answers inside the network

== 4. who may enter
PASS  CODE: no code means no account (403)  (status 403)
PASS  CODE: a wrong code means no account (403)  (status 403)
PASS  CODE: the right code creates a guest  (status 201)
PASS  link/invite mode: no code or a wrong code is refused, a right code is accepted
PASS  OPEN: a nickname alone creates a guest  (status 201)
PASS  open mode: a nickname alone creates a guest

== 5. the secured Control Centre (on the server's loopback)
PASS  the panel refuses a request without its token
PASS  the panel refuses a foreign Host header (421)
PASS  with its token the panel answers and says it is hosted
PASS  the panel's token never appears in the panel's log
PASS  the match server's control plane needs its bearer token (bridge, no token)
PASS  and answers with it
PASS  a guest account is created with a nickname only (no email, no password)
PASS  the page can tell whether a test is open (expected true)  ({"open":true,"maxPlayers":2})
PASS  a guest cannot get a ticket for a room of their own (only the test room)  (status 403)
PASS  a ticket for the open test room is issued  (status 201)
PASS  joining the room WITHOUT a ticket is refused (a leaked room code is useless)
PASS  the WebSocket join over wss:// with the ticket works  (session aGk...)
PASS  a cut connection is noticed as a drop (no close handshake)
PASS  the same guest gets a fresh ticket after the cut  (status 201)
PASS  and joins the room again over wss://
PASS  guest flow over wss: nickname -> ticket for the open test room -> join -> cut -> fresh ticket -> join again; no ticket of their own, no join without a ticket

== 6. a SIMULATED run driven from the Control Centre (headless clients, one forced drop): proves plumbing and reconnection, NOT human capacity
PASS  the simulated run finished
report 20261219-051023-connectivity-m1 verdict FAIL evidence simulated drops 1 reconnects 1
PASS  a report was written, labelled SIMULATED, never counted as human acceptance
PASS  the forced drop was seen and the seat came back (reconnection works through this hosted stack)
note: the timing verdict (FAIL) belongs to THIS machine, not to a rented server; see docs/ops/HOSTED_BETA.md

== 7. persistence, backup, graceful stop
PASS  a guest account is created with a nickname only  (status 201)
PASS  a guest account was created
PASS  stop and start again (the database volume is kept)
PASS  the guest session created before the restart still refreshes  (status 200)
PASS  and the account is still there  (status 200)
PASS  the guest's session and account survived the restart
PASS  the monitoring record (samples ndjson) is on the persistent state folder
PASS  samples carry cpu, memory, rooms, humans, step time, drops, reconnections and platform figures
PASS  backup (pg_dump)
PASS  restore into a throw-away database passes
PASS  the match server stops gracefully (exit 0)
PASS  the platform stops gracefully (exit 0)
PASS  both come back and the stack is healthy again

== 8. secrets
PASS  no secret value in the page, the logs, the saved reports or the container configuration (299 item(s) searched for 11 secrets)
PASS  the downloadable report archive is written (and passed the secret scan)

36 passed, 0 failed.   Report: /home/user/hv-run/validate-hosted.txt
```
