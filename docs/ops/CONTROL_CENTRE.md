# Beta testing Control Centre (founder-only, on your own Mac)

> Work in progress while the branch is built: the API section below is the contract between the Control Centre server
> (`scripts/beta-tunnel/control-centre.mjs`), the panel (`scripts/beta-tunnel/panel/`) and the headless harness
> (`ops/beta/testsession-harness.mjs`). The operating guide is added at the end of the work.

## API of the panel server (127.0.0.1 only)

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

## Headless harness contract (`ops/beta/testsession-harness.mjs`)

Runs in the driver container (`wahala-validate-driver:local`, Node 22 + the match server's SDK) on the stack's private network, with the
`ops/` folder mounted at `/repo/ops`. Arguments: `--platform http://platform:4567 --rumble http://rumble:2567 --invite <code> --clients N
[--drop-count K --drop-at-sec S --drop-for-sec D] [--prefix Sim]`. Every simulated client: makes its own guest player with the invite code
(the real signup, the real ticket check), asks for the open test's ticket (`POST /v1/test-session/ticket`), joins that room with the ticket,
presses Ready, plays (random stick and occasional generator) until the results arrive, and reports. Output: one line per event, each starting
with `HARNESS ` and a JSON object (`{ "ev": "joined"|"ready"|"results"|"dropped"|"reconnected"|"summary", … }`); the last is the `summary`.
Simulated clients are never reported as real humans.
