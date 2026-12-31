# Hosted beta: what was run, what passed, what could not be verified

> **Update, 31 December 2026 (release candidate, commit `d265b0ae`).** `validate-hosted.sh`: **49 passed, 0 failed**, on freshly built images and a freshly built page. It now opens the page in a real browser at phone size. That step exists because the earlier runs below, all green, missed that **no browser could start the hosted game** (every script was sent as `text/plain`; decision RC13). The operator switches `rooms`, `career` and `lockout` were tried on the running stack: each reached its container, and `rooms on` is refused while entry is open. Still **not** proven: a rented machine, a real domain and certificate, a physical phone, any number of people. The simulated run's timing verdict on this shared machine was FAIL again, as in December.

> **Update, 19 December 2026 (Quick Match + HTTPS admin entry).** CI of the previous commit `7a1bb80a` (run 50448463280): **success**, every job green. Re-run for this update (figures below): hosted validation 46/46, platform 218, server 367, root 5742, `tsc` (root, server, platform), `eslint .`, `check:static`. A real phone-size browser check (Playwright, iPhone 13 profile, 390 px) of the sign-in page and the panel behind the gate found and fixed one real bug (see `HOSTED_SECURITY.md`).

Branch `claude/wahala-hosted-beta-foundation-v1`, built from `claude/wahala-mac-first-test-v1` @ `364f1a46` (the common parent of the team-combat experiment and Career Stage B; neither is merged here). Run on a Linux sandbox (4 vCPU, 16 GB, Docker 29.9 with the `vfs` storage driver started by hand, outbound traffic through a TLS-inspecting proxy, Docker Hub rate-limited so `postgres:16`/`node:22-slim` came from `mirror.gcr.io` and the edge used `nginx:1.27-alpine`; none of that changes the stack's behaviour).

## Commands and results

| Check | Result |
| --- | --- |
| `ops/hosted/validate-hosted.sh --skip-build` (real images, real edge with TLS on a rehearsal host name, the secured Control Centre, 36 assertions) | **46 passed, 0 failed** (full output below; includes Quick Match and the HTTPS admin entry over real TLS) |
| `ops/beta/validate.sh --quick --no-build` (the pre-existing private-beta regression on this branch) | **230 passed, 1 failed**: the one failure was a stale assertion that expected 6 migrations when the base already has 7 (`0007_test_sessions.sql`); fixed in this branch (it now counts the files). Everything else of the base stack, including database kill/restart, platform outage, rollback and backup/restore, passes |
| Root `npx vitest run` (whole unit suite) | **368 files, 5742 tests passed** (1 file / 11 tests skipped by design) |
| `server/` `npx vitest run` | **35 files, 367 tests passed** (adds 19 Quick Match tests; `harness.integration.test.ts` is timing-sensitive: it failed once while the whole root suite and the platform suite ran beside it on 4 shared CPUs, and passed 4/4 when run alone, as in the earlier session) |
| `player-platform/` `npx vitest run` | **19 files, 218 tests passed** (adds `quickmatch.test.ts`; OpenAPI contract updated) |
| `tests/ops/hosted.test.ts` (sample shape, secret matcher, launcher helpers, edge and compose invariants) | 24 tests passed (plus 17 admin-gate tests in `tests/ops/admin-gate.test.ts` and 3 Quick Match / admin invariants: 97 tests in `tests/ops`) |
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
- **Quick Match** (new): with no test opened by anybody a new guest sees the casual match, gets a ticket and joins over `wss://`; a bare join and a party ticket are refused; a second ticket request inside 4 s is 429; opening a Control Centre test pauses it (409) and closing the test brings it back;
- **HTTPS admin entry** (new, real TLS, the real panel behind the gate): no page or API without sign-in; a wrong password, a wrong code and an unknown user get the same refusal; a good password + current code signs in (`__Host-` cookie, HttpOnly, Secure, SameSite=Strict) and reaches the hosted panel; the panel token never reaches the browser; a one-time code cannot be reused; a change needs this site's Origin and the panel header; stopping the panel is refused; a viewer can read monitoring but not testers or any change; sign-out kills the session; a foreign Host is 421; the audit log has sign-ins and no password; the admin file is 0600 and the leak check treats its hashes and keys as secrets;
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
- Career XP: off by default (`career off`); keep it off in capacity tests so they measure the match server.

## Full `validate-hosted.sh` output (46 passed, 0 failed)

```text
WAHALA hosted verification  2026-12-19T07:14:39Z  commit 8faf91cd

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
PASS  /login (Control Centre) is not served publicly: no API answer  (status 200)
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
GUEST FLOW: all passed
PASS  link/invite mode: no code or a wrong code is refused, a right code is accepted
PASS  OPEN: a nickname alone creates a guest  (status 201)
GUEST FLOW: all passed
PASS  open mode: a nickname alone creates a guest

== 5. the secured Control Centre (on the server's loopback) and its HTTPS sign-in for a phone
PASS  admin-web enable (port 18444)
PASS  admin-web add: a generated password and authenticator key were shown once
PASS  the admin file is private (0600)
PASS  the panel refuses a request without its token
PASS  the panel refuses a foreign Host header (421)
PASS  with its token the panel answers and says it is hosted
PASS  the panel's token never appears in the panel's log
PASS  the match server's control plane needs its bearer token (bridge, no token)
PASS  and answers with it
PASS  no sign-in, no panel API (401)  (status 401)
PASS  no sign-in, the page sends you to the sign-in form
PASS  the sign-in form is phone-sized, asks for the authenticator code and runs no script
PASS  a wrong password, a wrong code and an unknown user get the very same refusal
PASS  a good password + current code signs in (cookie: HttpOnly, Secure, SameSite=Strict, __Host-)
PASS  the signed-in browser reaches the REAL Control Centre (hosted mode)  (status 200)
PASS  the panel's own token and cookie never reach the browser
PASS  the real panel page loads with a sign-out button
PASS  the same authenticator code cannot be used twice
PASS  a change without this site's Origin is refused (403)
PASS  stopping the panel is refused over HTTPS (SSH only)
PASS  a change claiming another site as its origin is refused
PASS  an owner's change reaches the panel  (status 200)
PASS  a viewer signs in
PASS  a viewer can read the monitoring page
PASS  a viewer cannot read testers (invite codes)
PASS  a viewer cannot change anything
PASS  sign-out
PASS  the signed-out cookie is dead
PASS  a request for another host name is refused (421)  (status 421)
ADMIN ENTRY: all passed
PASS  HTTPS admin entry (real TLS, real panel): sign-in needs password + one-time code, generic refusals, token never shown, Origin and role rules, sign-out
PASS  the audit log records sign-ins and no password
PASS  the admin port is not the game's port: /login on the public game address is not the sign-in
PASS  Quick Match reports "open" without anybody opening a test  ({"state":"open","humans":0,"maxPlayers":16,"retryAfterSec":0,"xpAwarded":false})
PASS  the status never carries a room code and says casual matches award no XP
PASS  a ticket for the casual room is issued  (status 201)
PASS  asking again at once is rate limited (429)  (status 429)
PASS  a guest still cannot get a ticket for a room of their own  (status 403)
PASS  joining the casual room WITHOUT a ticket is refused
PASS  the WebSocket join over wss:// with the Quick Match ticket works
GUEST FLOW: all passed
PASS  QUICK MATCH: with NO test opened by anyone, a new guest sees the casual match, gets a ticket for it and joins over wss; a bare join and a party ticket are refused
PASS  quick match is ON by default in the hosted settings
PASS  Quick Match reports "paused" without anybody opening a test  ({"state":"paused","humans":0,"maxPlayers":0,"retryAfterSec":60,"xpAwarded":false})
PASS  the status never carries a room code and says casual matches award no XP
PASS  no ticket while Quick Match is paused  (status 409)
GUEST FLOW: all passed
PASS  QUICK MATCH pauses while an organised Control Centre test is open (no ticket, 409): the separate tests keep priority
PASS  a guest account is created with a nickname only (no email, no password)
PASS  the page can tell whether a test is open (expected true)  ({"open":true,"maxPlayers":2})
PASS  a guest cannot get a ticket for a room of their own (only the test room)  (status 403)
PASS  a ticket for the open test room is issued  (status 201)
PASS  joining the room WITHOUT a ticket is refused (a leaked room code is useless)
PASS  the WebSocket join over wss:// with the ticket works  (session vkN...)
PASS  a cut connection is noticed as a drop (no close handshake)
PASS  the same guest gets a fresh ticket after the cut  (status 201)
PASS  and joins the room again over wss://
GUEST FLOW: all passed
PASS  guest flow over wss: nickname -> ticket for the open test room -> join -> cut -> fresh ticket -> join again; no ticket of their own, no join without a ticket
PASS  Quick Match reports "open" without anybody opening a test  ({"state":"open","humans":0,"maxPlayers":16,"retryAfterSec":0,"xpAwarded":false})
PASS  the status never carries a room code and says casual matches award no XP
PASS  a ticket for the casual room is issued  (status 201)
PASS  asking again at once is rate limited (429)  (status 429)
PASS  a guest still cannot get a ticket for a room of their own  (status 403)
GUEST FLOW: all passed
PASS  QUICK MATCH returns by itself once the organised test is closed

== 6. a SIMULATED run driven from the Control Centre (headless clients, one forced drop): proves plumbing and reconnection, NOT human capacity
PASS  the simulated run finished
report 20261219-071625-connectivity-m1 verdict FAIL evidence simulated drops 1 reconnects 1
PASS  a report was written, labelled SIMULATED, never counted as human acceptance
PASS  the forced drop was seen and the seat came back (reconnection works through this hosted stack)
note: the timing verdict (FAIL) belongs to THIS machine, not to a rented server; see docs/ops/HOSTED_BETA.md

== 7. persistence, backup, graceful stop
PASS  a guest account is created with a nickname only  (status 201)
GUEST FLOW: all passed
PASS  a guest account was created
PASS  stop and start again (the database volume is kept)
PASS  the guest session created before the restart still refreshes  (status 200)
PASS  and the account is still there  (status 200)
GUEST FLOW: all passed
PASS  the guest's session and account survived the restart
PASS  the monitoring record (samples ndjson) is on the persistent state folder
PASS  samples carry cpu, memory, rooms, humans, step time, drops, reconnections and platform figures
PASS  backup (pg_dump)
PASS  restore into a throw-away database passes
PASS  the match server stops gracefully (exit 0)
PASS  the platform stops gracefully (exit 0)
PASS  both come back and the stack is healthy again

== 8. secrets
PASS  no secret value in the page, the logs, the saved reports or the container configuration (300 item(s) searched for 12 secrets)
PASS  the downloadable report archive is written (and passed the secret scan)

46 passed, 0 failed.   Report: <state>/validate-hosted.txt
```
