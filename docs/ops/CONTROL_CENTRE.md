# Beta testing Control Centre (founder-only, on your own Mac)

One page on your own computer to run the progressive remote capacity tests of WAHALA!: **2, 4, 8, 16 and 32 human players** (always 32
competitors in all, the rest server bots). You pick the size with one button, invite people, start the match, watch the server, read the
report and move to the next size, **without editing a file, rebuilding or restarting Docker between sizes**. It sits on top of the free
tunnel of [BETA_TUNNEL_TESTING.md](BETA_TUNNEL_TESTING.md) (Cloudflare Quick Tunnel); nothing here costs money and nothing here touches the
public offline game on GitHub Pages.

> **Honest limits.** One MacBook, one home connection, one temporary tunnel. A test measures *this setup*, not a hosted server, and says so
> in every report. No capacity is promised: the reports show what was measured. The simulated clients (section 9) are not people and are
> never reported as such. Whether remote people on real phones can play with 32 humans is exactly what *you* find out by running the
> ladder; nothing in this repository claims it already passed.

> **First real test on a Mac (two humans + 30 bots): follow [MAC_FIRST_TEST.md](MAC_FIRST_TEST.md)**, a one-page procedure with the exact steps, the stop procedure and the known risks.

## 1. Start (one command)

```bash
npm run beta:tunnel
```

That is the same command as before. It now also starts the Control Centre and opens it in your browser (or prints the link:
`npm run beta:tunnel:panel` shows it again at any time). Running it a second time while a test is up does **not** open a second tunnel: it
re-opens the panel. `npm run beta:tunnel:status` and `npm run beta:tunnel:stop` work as before.

**Double-click instead:** `Start WAHALA Test.command` in the repository folder does the same (Finder: right-click > Open the first time).
Keep its window open while you test; closing it stops everything.

First time only (about 20 minutes, all free): Docker Desktop, Node.js, `brew install cloudflared`, `npm ci`; the details and the
"real Cloudflare" first-run checks are in [BETA_TUNNEL_TESTING.md](BETA_TUNNEL_TESTING.md) sections 1 and 9.

## 2. A testing day

1. **Add everybody first.** Cloudflare's email list is fixed when the tunnel opens (section 6). Add the addresses of everyone who will
   *ever* join today (up to 32 people, one list) before `npm run beta:tunnel`: `npm run beta:tunnel -- --testers "a@x.com,b@y.org,..."`
   (or `npm run beta:tunnel:testers -- add ...`).
2. Run `npm run beta:tunnel`. Wait for **THE TEST IS RUNNING**; the Control Centre opens.
3. **Invite:** in *Testers*, press **Copy invitation** next to each person and send them their own message (private link + their own invite
   code). They open the link, pass Cloudflare's email check, type the invite code, and see **Join the test session** when you have opened a test.
4. **Pick the capacity:** press one of the five buttons (section 3). The test room opens. Choose mode, arena, duration, difficulty if you
   want something other than the defaults (Free-for-All, random arena, 3 minutes, Standard bots).
5. **Wait in the lobby:** the page shows humans connected / ready of the target, who is who, and each player's opt-in numbers.
6. **START** (section 5). Watch *Live monitoring*. Players see the normal match.
7. When the match ends press **Return to lobby** (or **Rematch**): the same room, the same people. The report is filed on its own.
8. Read the report (*Reports and history*). **You** decide the next step: click the next capacity button. Nothing starts or escalates by itself.
9. Done: **Safe stop** (asks first if people are connected or a match is running).

## 3. The five capacities

| Button | Humans (you included) | Server bots | Competitors |
| --- | ---: | ---: | ---: |
| 2-Player Test (Connectivity) | 2 | 30 | 32 |
| 4-Player Test (Gameplay) | 4 | 28 | 32 |
| 8-Player Test (Network Stability) | 8 | 24 | 32 |
| 16-Player Test (Performance) | 16 | 16 | 32 |
| 32-Player Test (Full Capacity) | 32 | 0 | 32 |

*Advanced: custom* takes any humans + bots with 2 to 32 competitors in all and at least one human. **The match server validates every
combination** (unknown preset, 0 humans, more than 32, a preset altered with extra numbers, an unknown mode / arena / duration / difficulty
are all refused with 400); the page only offers valid choices, but a hand-made request gets the same answer. Changing a capacity is allowed
while the room is in the lobby and changes the *same* room: the people stay.

Defaults and rules: duration 3 min (5 min optional), Standard bots (`difficulty` is the game's normal level), arena random (the draw is
recorded in the report) or one of the Rumble stages, Free-for-All or Team (friendly fire optional). One test room and **one active match at a
time** (the server refuses a second room while a test match runs, and the normal two-matches limit is untouched for everybody else).

## 4. The controlled lobby

A test room is not a public lobby. A player has no Start button and no rules to change; the test host (you) starts the match. The lobby
shows them *"N of M players connected, K ready"*. The normal 30-second automatic matchmaking is **unchanged outside controlled sessions**
(the test room never auto-starts; tested in `server/test/testSession.test.ts`). The room code is a secret of the room: players never see
or type it (the platform hands out a signed ticket to an invited, signed-in player while a test is open), and the panel shows it only
behind a *Reveal* control.

## 5. Start rules (no silent start with fewer humans)

The **strict** START needs: every intended human connected **and** every connected human ready. Otherwise the server refuses with the reason
("waiting for 1 more human: 3 of 4 are connected", "1 connected player is not ready yet"). Two explicit overrides exist, each on its own control
and each **recorded in the report**:

* **Start with fewer humans** (a confirmation asks first): starts with whoever is connected and ready; the rest of the 32 seats are bots.
  The report records the target, the humans actually present and the bots actually used, and the test is **INCOMPLETE for that capacity** even if
  the match plays perfectly.
* **even if some players are not ready**: starts although a connected player has not pressed Ready.

A player who joins after the match started is refused (the room is playing); a third player beyond the target is refused at the door.

## 6. Testers, invitations and Cloudflare's email list

* **Add many at once** (paste commas, spaces or lines). Each person gets a private link (a token in the gate), **their own invite code**,
  and a number (`t1`, `t2`...) that is the only name the entrance log and the status board use for them.
* **Status per person** from the entrance log: invited, entered (used their link), signed in (their player exists), joined (asked for the
  test's ticket), connected (a WebSocket was accepted). Connected nicknames and the ready count are in the lobby.
* **Remove** revokes the private link and the invite code at once (the entrance reloads; the accounts service refreshes; people already
  playing are removed with the Players table's *Remove* button).
* **Limitation (Cloudflare):** `cloudflared --allowed-mail` takes its list when the tunnel starts. Someone added *after* the tunnel opened has a
  working private link and invite code but **cannot pass Cloudflare's email check until the next start** (a new address). The page marks them
  "not in Cloudflare's list" and warns you. This is why you add everyone first. Nothing bypasses authentication to avoid a restart: the
  email check, the private link, the invite code and the signed ticket all stay on.
* Groups of up to 32 are the same list. The platform's invite-code and per-IP rate limits apply to everybody; the harness respects them.

**Never exposed:** tester emails, private links and invite codes appear only on your own loopback panel. They are not written to the report,
the CSV, the Control Centre log, the match server log, the tunnel log or Git (`tests/ops/control-centre.test.ts` and the acceptance run scan for them).

## 7. Live monitoring

Updated every second; the section says *not available* where a number does not exist, and never invents one.

| Group | What | Source |
| --- | --- | --- |
| Server | CPU % of one core, memory, container CPU/memory (`docker stats`, every 5 s), tick rate (ticks/s against 60), step time p99, timer lateness p99, event-loop delay p99, dropped ticks, rooms, matches, humans, bots | the match server's own counters through its control plane; Docker |
| Network (the game's own traffic) | bytes out and messages in per second, inputs accepted / stale, invalid messages, drops and reconnects, bot take-overs, WebSocket upgrades and refusals at the entrance | match server counters; the entrance log |
| Players (opt-in only) | frame rate, ping p50/p95, jitter, load time, errors, device class and browser family | a player's own tick box "share performance details" (section 11) |

**Not measured:** your household internet bandwidth (the figures are the game's *application* traffic, not what your router carries) and
anything on a player's screen. The report says so.

## 8. Reports and verdicts

A report is filed for **every match** (provisionally when it ends, final when the room returns to the lobby or the test closes). It holds:
test id, date, build commit and version, capacity and preset, actual peak simultaneous humans, humans / bots at start, arena and mode,
server CPU and memory, tick rate and duration, application traffic, latency (opt-in), disconnect / reconnect counts and success, completion
(did the simulation finish, did the room return to the lobby), errors, known limitations, evidence kind, a recommended next stage.
Download Markdown, JSON or CSV per test, or **history.csv** (one row per test). They are kept on your Mac in
`ops/beta/tunnel-state/tests/<id>/` (that folder is private and git-ignored).

| Verdict | Means |
| --- | --- |
| **PASS** | the intended humans were connected at the same time, the match completed, the room returned to the lobby and no measured limit was crossed |
| **WARNING** | it worked, but a limit was crossed (see the reasons) |
| **FAIL** | a hard limit was broken, the server restarted, ticks were dropped for a sustained time, the match could not run |
| **INCOMPLETE** | fewer humans than the target were present, or the match / return to lobby did not complete. **Fewer humans than the target is always INCOMPLETE**, even if gameplay completed perfectly and even if a limit was also crossed (the report then adds "the measurements alone say FAIL / WARNING" and keeps every reason, so nothing is hidden) |

### Capacity result

Beside the verdict every report carries `capacityResult`, shown under each size button on the panel (the latest test of that size **with
real people**; `NOT TESTED` when there is none):

| capacityResult | Means |
| --- | --- |
| **PASS** | verdict PASS with real people, and all of that size's humans were connected at once |
| **FAIL** | verdict FAIL with all of those humans there |
| **INCONCLUSIVE** | fewer real humans than the target, a warning, or a match that did not complete (also the provisional report) |
| **NOT TESTED** | simulated clients, or no test of that size yet |

A report also records the outcome (draw, team, human or bot: never a name), friendly fire, the server version and commit, simulation
step time p50 / p95 / p99, and (opt-in) main-thread stalls (frames of 100 ms or more) and the page's load time.

### Player feedback (optional)

On the results screen of a controlled test session (never elsewhere) a player may tap **Rate this match (optional)**: overall 1 to 5,
"did it feel smooth?" (yes / some lag / a lot of lag), "controls OK?" and one comment of at most 280 characters. **Skip** closes it;
nothing is sent unless they press **Send**. The form says who sees it. The server accepts it only in a test room, only for a finished
match of that session, one per player per match (the latest wins), and strips control characters. The report lists it as P1, P2... (the
player's number in the session) with no nickname, account, address or user agent; the panel shows the live lobby's numbers beside
nicknames, so in a small test you may be able to tell who wrote what. Comments are untrusted text: shown as plain text in the panel,
as code spans in Markdown, and CSV cells that look like formulas are prefixed with `'`. Room codes, invite codes, tokens, e-mail addresses
and links typed into a comment are replaced by `[removed]` before anything is saved. **Feedback never changes a verdict.** Feedback that
arrives after a report was written is added to it while the test room is open. The form disappears when you press *Return to lobby*, so
give people a moment on the results screen first.

### Retention

Reports older than **90 days** are deleted when the panel starts and once a day; the newest **20** are always kept. To change it, put
`{"days": 30, "keepNewest": 40}` in `ops/beta/tunnel-state/retention.json` (hosted: `ops/hosted/state/retention.json`); `keepNewest`
cannot go below 20. Only folders under `tests/` whose name has the Control Centre's own test-id form are ever removed.

The limits are in `ops/beta/test-thresholds.json` (tick rate below 58 Hz warns, below 50 fails; CPU 70 / 90 %; memory 800 / 1000 MB;
step p99 12 / 16 ms; lateness 20 / 50 ms; event loop 40 / 100 ms; ping p95 250 / 600 ms; stale inputs 2 / 10 %; players' frame rate under 30 /
15 fps...). They are *starting* values from the repository's monitoring rules, not proven service levels. To change them for your runs put
a file with the same shape (any subset of keys) at `ops/beta/tunnel-state/thresholds.json`; no restart needed.
**Only a PASS with real people is acceptance. The recommendation is advice: the next capacity is always your click.**

## 9. The headless harness (simulated network clients)

*Simulated test* in the panel (or `POST /api/harness/run`) opens the test as **simulated**, starts N headless clients in a Docker container
on the stack's private network (the real platform signup with a dedicated invite code, the real ticket check, the real WebSocket protocol),
presses Ready for all of them, starts the match, and files a report marked **SIMULATED**. It can cut one client's connection to exercise
reconnection. It proves the *server side*: ticket validation, join limits, tick budget and CPU at that many connections. It does **not**
prove anything about phones, browsers, screens, controls or real home networks, and it is never reported as real-human or
physical-device acceptance: the verdict page says SIMULATED, `realHumanAcceptance` is false, and the recommendation is "repeat with real people".
The first run builds the small driver image (`wahala-validate-driver:local`, a few minutes, once).

## 10. Security model

* The panel listens on **127.0.0.1 only**; it needs a cookie from the private link printed at start (a random token per run), a loopback `Host`
  header (DNS-rebinding guard), a same-origin `Origin`, and for every POST the header `x-wahala-panel: 1` and JSON. It is never routed by the edge:
  the acceptance run proves `/api/state`, `/control/*` and `/internal/*` do not exist at the public address, and the launcher checks it
  before it prints anything to share.
* The match server's control plane is a separate port that exists only when a token is set, is reachable on the host's loopback only (through a small forwarding container, `control-bridge`, because the match server sits on an internal Docker network that cannot publish ports),
  needs a bearer token held in a secret file, and the edge never proxies it. Starting, changing or closing a test needs that token; no tester
  credential opens it.
* Players still pass **all four locks**: Cloudflare's email check, the private link, the invite code, and a platform-signed ticket for
  the room. The control plane adds a *founder's say over one room*, never a way in.
* The test room opens only through the control plane (a client option cannot ask for it), an invited player is not able to start, change or
  close it, and the server enforces the capacity, the start rules and the single active match.

## 11. Privacy of the optional performance details

Off by default and forgotten when the player leaves the room. Ticking it sends, every ~10 s while a match plays and only into a controlled
test room: frame rate, stalls, ping, jitter, load time, an error *count*, a coarse device class (phone / tablet / desktop) and browser family. No
name, address, user-agent string, identifier or page content. The server validates and bounds every report and ignores it outside a test.
Reports list players as P1, P2... with these facts only.

## 12. Where things are

| What | Where |
| --- | --- |
| Launcher | `scripts/beta-tunnel.mjs` (+ `scripts/beta-tunnel/`) |
| Control Centre server / panel | `scripts/beta-tunnel/control-centre.mjs`, `scripts/beta-tunnel/panel/` |
| Report and verdict model | `scripts/beta-tunnel/report.mjs`, `ops/beta/test-thresholds.json` |
| Match server test session | `server/src/core/testSession.ts`, `testRegistry.ts`, `control.ts` |
| Platform test-session tickets | `player-platform/src/testsessions/`, migration `0007_test_sessions.sql` |
| Harness | `ops/beta/testsession-harness.mjs` |
| Your data | `ops/beta/tunnel-state/` (private): `tests/`, `testers.json`, `secrets/`, `logs/` |

## 13. If something goes wrong

* *The panel says "match server control channel is not answering"* wait ten seconds; the services may still be starting. If it stays,
  `npm run beta:tunnel:logs -- rumble`.
* *"fewer humans than the target" and you did not expect it:* someone is not connected (look at Testers status and the Players table).
* *A player cannot get in after you added them:* they were added after the tunnel opened (section 6): stop and start with the full list.
* *The tunnel dropped:* the address changed; stop and start; testers need their new links (Copy invitation again).
* *A match looks slow:* read the live panel and the report's reasons; compare with the simulated run for the same capacity.

## 14. What existed and what is new

| Existed (reused, not duplicated) | New in this work |
| --- | --- |
| The tunnel launcher, status, stop, testers, invites, self-test | The Control Centre, `panel` command, `.command` launcher, per-tester numbers and invite codes |
| Cloudflare email check, gate cookie, invite codes, signed tickets, edge rate limits | Test-session ticket route (no code typed), `/control` never routed, per-tester log label |
| The match server, lobby, metrics, guard, monitoring rules | Controlled test room, five presets with server-side validation, strict start rule, one-active-match exclusivity, consecutive matches in one room, control plane, opt-in telemetry |
| The load driver for matches (`ops/beta/load.mjs`) and the driver image | The test-session harness (platform signup + ticket + test room) |
| Monitoring thresholds (`ops/monitoring/rules.mjs`) | Per-test verdict thresholds, reports (Markdown / JSON / CSV), history |


## 15. Acceptance results (what was run, and what it does not prove)

`npm run test:control-centre-e2e` (developer command: Docker, root and Chromium; it needs neither `cloudflared` nor the internet) starts the real launcher in its test mode (a local stand-in for Cloudflare), the real Docker stack and the real Control Centre, and records everything in `docs/measurements/control-centre/` (`control-centre-e2e-results.json`, `control-centre-e2e-launcher.log`, `simulated-capacity-results.json`, the screenshots `real-*.png`).
**87 checks, 0 failed** (guards 25, presets and server-side validation 21, testers 10, two real browsers 1, simulated harness 20, leak scan 5, safe stop 3, launcher 2). Then the browser step alone was run once more to take full-page screenshots of the panel with real data (11 checks, 0 failed).

What the run proved: the panel and the control plane refuse every request without their credentials, host, origin and header, and neither exists at the public address; all five presets and the server-side refusals (unknown preset, preset with extra numbers, 0 humans, 33 or 1 competitors, unknown mode / arena / difficulty, a 7-second match); tester add / remove / invitation and the Cloudflare-list warning; **two real browsers** joining by ticket with no room code typed, the controlled lobby (no Start button, no room code), the strict start refused with `no_humans` / `not_ready`, the opt-in performance report reaching the founder only from the player who ticked the box, match 1 played and filed, **a switch to the 4-human preset with no restart**, the strict start refused with `waiting_for_humans`, an explicit start with fewer humans, match 2 played in the same room and filed as **INCOMPLETE**; no tester address, link, invite code, room code or token in any saved file; a safe stop from the panel.

### Simulated capacity runs (headless network clients, NOT people, NOT phones)

One run per preset on the same stack, in a Linux sandbox with software rendering and a user-space Docker storage driver. `Verdict` is the report's own verdict for a **SIMULATED** test: it never counts as real-human acceptance. The 8-human run cut one client's connection for 8 s and brought it back.

| Humans + bots | Verdict | CPU mean / p95 (one core) | Memory max | Tick Hz | Dropped ticks | Step p99 max | Traffic out | Drops / reconnects | Reasons |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 + 30 | WARNING | 30.1 / 40.8 % | 175 MB | 60 (min 59) | 0 | 12 ms | 20.4 KB/s | 0 / 0 | step_time |
| 4 + 28 | WARNING | 34.9 / 48.4 % | 177.6 MB | 60 (min 59) | 0 | 14.5 ms | 42.6 KB/s | 0 / 0 | step_time |
| 8 + 24 | WARNING | 29.9 / 39.3 % | 191.1 MB | 60 (min 59) | 0 | 13.1 ms | 83.3 KB/s | 1 / 1 | step_time, disconnections, bot_takeover |
| 16 + 16 | PASS | 23.7 / 32.8 % | 187.5 MB | 60 (min 59) | 0 | 10.4 ms | 152.1 KB/s | 0 / 0 | none |
| 32 + 0 | PASS | 9.7 / 13 % | 178.8 MB | 60 (min 59) | 0 | 2.5 ms | 211.3 KB/s | 0 / 0 | none |

Read with care: the WARNING reasons are step times of 12 to 14.5 ms against a budget of 16.7 ms at two to eight humans (the bots' decisions dominate there, which is why the 32-human run with no bots is the lightest); a sandbox is not a MacBook and the numbers say nothing about one. Nothing here is a statement about MacBook capacity.

### The first real-browser matches in the same sandbox

Report 1 (2 real browsers, Chromium software-rendered next to the server on the same few cores) was filed **FAIL**: simulation step p99 27.5 ms (limit 16) and players' ping around one second (p50 1.1 s, p95 3.1 s), most likely because the browsers' own software rendering competed with the server for the same few cores (not isolated: the run did not measure that cause). That is the plausible reading, not a proven one; it is why the real tests run on remote people's devices. It is reported as measured and was not tuned away; the second report is INCOMPLETE as designed.

### The existing tunnel suite (`npm run test:beta-tunnel-e2e`) after this work

Run in the same sandbox: **53 of 54 checks pass; 1 fails** ("live game sockets were accepted through the email check": the entrance counted **3** WebSocket upgrades, the check wants at least 4). The same suite on the **base commit `a53ff42`, without any of this work, gives the same result (53 of 54, 3 upgrades)**, so it is not a regression of this work: the two browsers simply opened fewer sockets in this slower sandbox than in the recorded run of 2026-11-28 (54 of 54, 8 upgrades). The check was **not loosened** and the recorded 54 / 0 result in `docs/measurements/beta-tunnel/` was left as it was. Every other area of that suite still passes (the entrance's refusals, the three locks, tickets, never-public routes, the operator commands, the two browsers' whole game with a dropped connection and a reconnection, the shutdown).

### Defects found and fixed by running the real stack

* `--testers` added people after they had been numbered, so the gate file got a bad label and the launcher stopped (regression test in `tests/ops/control-centre.test.ts`).
* Docker cannot publish a port of a container on an `internal` network: the control port is now reached through a tiny forwarding container (decision CC-2).
* The panel rewrote the invite-code list with mode 0600, so the recreated accounts service could not read it and crash-looped (mode and regression assertion fixed); the platform recreate now waits for health.
* The panel answered 503 for the first calls before its first sample: it now asks once, on demand.
* The room code was still rendered in a controlled lobby (the `hidden` attribute lost to a display rule): it is no longer rendered at all (screen test).
* Fewer humans than the target with a limit also crossed was reported FAIL: it is now INCOMPLETE, with the measured level kept visible (report test).
* Simulated clients reported 0 fps, which counted as a FAIL: frame rate and load time are now "not measured" for simulated evidence (report test).
* A CI-only flake of the harness integration test (a client that missed its first telemetry window): the harness now looks again every second.

### Not tested, so not claimed

Cloudflare's real network and a real `cloudflared`; **the real email login**; a Mac (the launcher is plain Node and Docker Compose, but the whole stack has only run on Linux); **any physical phone; any remote human; any real 2 / 4 / 8 / 16 / 32-person test**; mobile data or any Nigerian network. The simulated numbers are not acceptance.

### Phone check (mock server, not a phone)

`node scripts/beta-tunnel/panel/panel-check.mjs` also runs a whole round by touch at 390 x 844 and 844 x 390 (choose each of the five sizes
with one tap, open, copy the invitation, counts, start, monitoring, back to lobby, a second match, JSON and readable report downloads,
feedback; no sideways scrolling, targets at least 44 px): 160 of 160 checks passed in Chromium against the mock API. No physical phone.

## Appendix A. API of the panel server (127.0.0.1 only)

Every route needs the panel cookie (`wahala_panel`, set by opening the printed `http://127.0.0.1:<port>/?k=<token>` once) and every
`POST` needs the header `x-wahala-panel: 1` with a JSON body. Errors are `{ "error": "text" }` with a 4xx/5xx status.
Emails and invitation links appear **only** in these responses (the panel is on your loopback); never in files, logs or reports.

### `GET /api/state`

```jsonc
{
  "now": "ISO time",
  "infra": {
    "running": true,
    "tunnelUrl": "https://x-y.trycloudflare.com",      // null before the tunnel is up
    "tunnelUp": true,
    "startedAt": "ISO",
    "build": { "commit": "abc1234", "dirty": false, "branch": "claude/...", "frontendBuiltAt": "ISO|null" },
    "emailCheck": "cloudflare" | "off",
    "services": [{ "name": "edge", "state": "running", "health": "healthy" }],   // edge, platform, rumble, db, monitor, backup
    "backend": { "matchServer": "ok"|"down", "platform": "ok"|"down", "database": "ok"|"down" },
    "docker": { "at": "ISO", "rumble": { "cpuPercent": 12.3, "memMb": 210, "memLimitMb": 1024 }, "platform": {...}, "db": {...}, "edge": {...} } | null,
    "cloudflareListStale": false                         // testers were added after the tunnel opened
  },
  "session": null | {                                     // the open test room, as the match server reports it
    "id": "ts-…", "createdAt": "ISO",
    "config": { "preset": "gameplay"|"custom"|…, "label": "Gameplay Test", "humans": 4, "bots": 28, "mode": "deathmatch"|"team",
                "arena": "random"|"<stage id>", "durationSec": 180, "difficulty": "standard", "friendlyFire": false, "evidence": "real"|"simulated" },
    "phase": "lobby"|"countdown"|"playing"|"results",
    "roomCode": "ABC234",                                 // a secret of the room: show only behind a "reveal" control, never log
    "countdownMs": null | 2100, "waitingForSlot": false,
    "members": [{ "id": "m1", "name": "Ada", "ready": true, "connected": true, "botControlled": false, "verified": true,
                  "seat": null, "drops": 0, "reconnects": 0,
                  "telemetry": null | { "reports": 3, "fps": 57.2, "fpsMin": 41, "frameP95Ms": 22, "rttP50Ms": 35, "rttP95Ms": 80,
                                        "jitterMs": 5, "loadMs": 2800, "errors": 0, "device": "phone", "browser": "safari" } }],
    "counts": { "target": 4, "connected": 3, "ready": 2, "inRoom": 3, "extra": 0, "botsExpected": 28, "botsIfStartedNow": 29, "disconnected": 0 },
    "start": { "strict":  { "ok": false, "refusal": "waiting_for_humans", "message": "…", "humans": 3, "bots": 29, "belowTarget": true, "readyCount": 2, "connectedCount": 3 },
               "fewer":   { "ok": false, "refusal": "not_ready", "message": "…", "humans": 3, "bots": 29, "belowTarget": true, "readyCount": 2, "connectedCount": 3 } },
    "running": null | { /* MatchRecord of the match in progress */ },
    "matches": [ /* MatchRecord of every match of this session, oldest first */ ],
    "telemetryRejected": 0,
    "announced": true                                      // the platform knows this is the open test: invited players can get a ticket
  },
  "live": {
    "points": [ { "t": 1700000000, "phase": "playing", "connected": 4, "cpu": 31.2, "rssMb": 210, "tickHz": 60.0, "stepP99": 2.1,
                  "latenessP99": 3.4, "loopP99": 1.2, "outKBps": 180, "inMsgsPerSec": 38 } ],   // newest last, at most 180, one per second
    "current": { /* the last point */ } | null
  },
  "activeTest": null | { "id": "20261203-101500-gameplay", "preset": "gameplay", "matchN": 1, "startedAt": "ISO" },
  "history": [ /* the last 20 report summaries, newest first (see GET /api/tests) */ ],
  "capacity": { "connectivity": "NOT TESTED", /* one of PASS, FAIL, INCONCLUSIVE, NOT TESTED per preset */ },
  "harness": { "state": "idle"|"running"|"done"|"failed", "preset": "gameplay", "startedAt": "ISO", "message": "text", "clients": 4, "joined": 4, "ready": 4 },
  "warnings": ["text", …]                                  // plain-language things the founder should know now
}
```

### Session actions (all `POST`, JSON body, answer `{ "session": … }` unless noted)

| Route | Body | Meaning |
| --- | --- | --- |
| `/api/session` | `{ "preset": "connectivity"|"gameplay"|"stability"|"performance"|"capacity" }` or `{ "preset": "custom", "humans": 6, "bots": 20 }`, plus optional `mode` (`deathmatch`\|`team`), `arena` (`random`\|stage id), `durationSec` (180\|300), `difficulty`, `friendlyFire`, `evidence` | Open the test room, or change it (lobby only). 409 when it cannot be changed now. |
| `/api/session/start` | `{ "allowFewer": false, "allowUnready": false }` | Start the match. Answers `{ "decision": {…}, "session": {…} }`; `409` + the decision when refused. |
| `/api/session/cancel` | `{}` | Cancel a pending countdown. |
| `/api/session/lobby` | `{}` | After a match: everybody back to the lobby (same room, same people). |
| `/api/session/kick` | `{ "member": "m3" }` | Remove one player from the lobby. |
| `/api/session/close` | `{}` | End the test and close the room. |

Presets: `GET /api/presets` → `{ "presets": [{ "id": "connectivity", "label": "Connectivity Test", "humans": 2, "bots": 30 }, …] }`
and `{ "arenas": [{ "id": "rumbleOshodi", "label": "…" }], "difficulties": ["rookie", …, "nightmare"], "durations": [180, 300] }`
(same body, both keys).

### Testers

`GET /api/testers` →
`{ "testers": [{ "id": "t1", "email": "ada@example.com", "addedAt": "ISO", "status": "invited"|"entered"|"signed_in"|"joined"|"connected",
"lastSeen": "ISO|null", "inCloudflareList": true, "hasInviteCode": true }], "cloudflareListStale": false, "counts": { "total": 8, "entered": 5, … } }`

* `status` is the furthest step the edge log proves for that tester: `invited` (nothing seen), `entered` (private link used), `signed_in`
  (their player was made), `joined` (asked for the test's ticket), `connected` (a WebSocket upgrade was accepted).
* `inCloudflareList` is false for anybody added after the tunnel opened (Cloudflare's list is fixed when the tunnel starts): they cannot
  pass Cloudflare's email check until the next start.

| Route | Body | Meaning |
| --- | --- | --- |
| `POST /api/testers/add` | `{ "emails": "ada@x.com, bayo@y.org\nchidi@z.net" }` | Add many at once; each gets a private link and their own invite code. One platform refresh for the whole batch. Answers `{ "added": [...], "already": [...], "bad": [...], "restartNeeded": true }`. |
| `POST /api/testers/remove` | `{ "id": "t3" }` | Revoke: the private link and the invite code stop working at once. |
| `GET /api/testers/:id/invitation` | – | `{ "text": "…ready-to-send message…", "link": "https://…/__enter?k=…", "inviteCode": "wb-…" }` (404 when the tunnel is not running: the link needs the address). |

### Reports

`GET /api/tests` → `{ "tests": [ { "id", "date", "preset", "label", "evidence": "real"|"simulated", "verdict": "PASS"|"WARNING"|"FAIL"|"INCOMPLETE", "targetHumans", "humansAtStart", "peakHumans", "botsAtStart", "mode", "arena", "cpuP95", "tickHzMin", "rttP95", "final": true }, … ] }` newest first.
`GET /api/tests/:id/report.md | report.json | report.csv` downloads (`text/markdown`, `application/json`, `text/csv`); `GET /api/tests/history.csv` is the comparison table of every test.
`GET /api/thresholds` → the thresholds in force (defaults from `ops/beta/test-thresholds.json`, founder overrides from the state folder).

### Infrastructure and harness

| Route | Body | Meaning |
| --- | --- | --- |
| `POST /api/infra/stop` | `{ "confirm": false }` | Safe stop. When a match is counting down or playing, or people are connected, answers `409 { "error": "…", "needsConfirm": true, "warning": "…" }`; send `{ "confirm": true }` to stop anyway. |
| `POST /api/harness/run` | `{ "preset": "gameplay", "mode": …, "arena": …, "durationSec": …, "difficulty": …, "dropSeconds": 0 }` | Run the headless load harness for that capacity: opens the test room as `simulated`, runs the simulated clients, starts the match when they are all ready, files the report. |
| `POST /api/harness/cancel` | `{}` | Stop a harness run. |

## Appendix B. Headless harness contract (`ops/beta/testsession-harness.mjs`)

Runs in the driver container (`wahala-validate-driver:local`, Node 22 + the match server's SDK) on the stack's private network, with the
`ops/` folder mounted at `/repo/ops`. Arguments: `--platform http://platform:4567 --rumble http://rumble:2567 --invite <code> --clients N
[--drop-count K --drop-at-sec S --drop-for-sec D] [--prefix Sim]`. Every simulated client: makes its own guest player with the invite code
(the real signup, the real ticket check), asks for the open test's ticket (`POST /v1/test-session/ticket`), joins that room with the ticket,
presses Ready, plays (random stick and occasional generator) until the results arrive, and reports. Output: one line per event, each starting
with `HARNESS ` and a JSON object (`{ "ev": "joined"|"ready"|"results"|"dropped"|"reconnected"|"summary", … }`); the last is the `summary`.
Simulated clients are never reported as real humans.

Extra arguments: `--max-wait-sec W` (how long to wait for the founder to open the room, default 120), `--play-after-start true|false`,
`--stagger-ms` (default 40), `--start-wait-sec` / `--results-wait-sec` / `--linger-sec` / `--signup-wait-sec`. Events: `started`, `joined`,
`ready`, `matchStarted`, `dropped`, `reconnected`, `results`, `error`, `summary`. Exit 0 only when every client joined, readied and received
identical results, and every planned drop was carried out and came back; otherwise 1 (the summary is still printed); 2 for bad arguments.
The summary always says `kind: "simulated-network-clients"` and `realHumans: 0`. Nothing secret is printed: no invite code, token, ticket
or room code (the SDK's own log lines are swallowed and counted). `--no-platform --room CODE` exists only for the match server's own
integration test.

## Appendix C. Match-server control plane (not for people; the Control Centre is its only client)

A bearer-token listener on the match server's separate port 2568, created only when `RUMBLE_CONTROL_TOKEN` is set. Routes (all need
`Authorization: Bearer <token>`, answer 401 otherwise): `GET /control/v1/state | presets | events`, `POST /control/v1/session | session/start |
session/cancel | session/lobby | session/kick | session/close`. The token is a secret file (`secrets/rumble_control_token`) read inside the
container; the port is published by the `control-bridge` container on the host's `127.0.0.1` only (the match server itself publishes nothing); the edge answers `/control` with 404.
