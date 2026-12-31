# Hosted beta: Quick Match (casual play without you)

**The gap this closes.** In the first hosted foundation a guest could only get a ticket for the test room *you* opened in the Control Centre, so an empty server meant nobody could play. **Quick Match** lets any signed-in guest join a casual match whenever the hosted server is running, with no administrator involved. The organised 2 / 4 / 8 / 16 / 32-human tests are separate and unchanged.

## What a player sees

On the entry screen of a hosted build: a **Quick Match** card ("Jump into a casual match", `n of 16 players waiting. Bots fill the rest and it starts on its own.`, a line that says whether Career XP is on: it follows the server's switch) and one button. No room code, no settings, no host. If every casual match is busy it says so with a retry time; while you have an organised test open it says the host is running a test.

## How it works (server-controlled, nothing a client can steer)

```
match server (owns the room)            player platform                     guest's browser
  keeps ONE casual lobby open  ──signed──▶  remembers: open / busy / paused / off   GET  /v1/quick-match        → state only, never the room code
  announces it every ~10 s        (HMAC)    issues a 2-minute, single-use        POST /v1/quick-match/ticket → ticket for exactly that room
  verifies every ticket again                  ticket bound to that room code      then a normal wss join with the ticket
```

* **Server-created rooms only.** The match server creates the lobby itself (`createRoom` with an internal flag). A client cannot name, create or configure a Quick Match room; `joinOrCreate` quick play stays refused when tickets are required, and a bare join without a ticket is refused (checked by the validation).
* **Fixed rules, chosen by the server:** Deathmatch, friendly fire off, default bot difficulty, a random arena from the existing pool, 180 s, bots fill the 32 slots. Nobody can start, change settings, rematch or kick (those messages are ignored for casual rooms; tested).
* **One casual lobby at a time**, up to `RUMBLE_QUICK_MAX_HUMANS` humans (16). It starts `RUMBLE_QUICK_FILL_SEC` (25 s) after the first human joins, or at once when full. After the match the room lingers 45 s, then a fresh lobby opens by itself.
* **Caps (all enforced on the server):** `RUMBLE_QUICK_MAX_PLAYING` casual matches playing at once (default **1**, kept below `RUMBLE_MAX_PLAYING_ROOMS` = 2 so an organised test can still start); the existing CPU budget and per-room limits still apply; one seat per account in a room; tickets only for the announced room; **one ticket per player per 4 s**; seats handed out are counted before the server's own count catches up (no stampede past the cap); the platform's per-address and everyone-together guest limits still apply (`PLATFORM_GUEST_HOURLY_CAP`, edge zones).
* **No privilege.** The platform's `test-session` ticket scope still refuses party tickets (a guest cannot make a room of their own, verified); no administrative route exists for Quick Match; the match server's control plane and the platform admin API are untouched.
* **Organised tests keep priority.** While a Control Centre test is open, Quick Match **pauses**: no new casual lobby, tickets answer 409 "the host is running an organised test", empty casual lobbies are closed. It returns by itself when the test closes. A casual match already in progress finishes first (at most about 3 minutes); the panel then shows `another_match_running` until it ends.
* **Career XP follows one switch (decision RC4).** A Quick Match is a *public* match, so with Career on (`wahala-hosted.sh career on`) it pays the public rate (100 for a win, 50 otherwise) from the signed report; with Career off (the default) nothing is paid. The API states which with `xpAwarded: true / false` and the page shows it. A match with one human and bots pays 0, an early quit pays 0, and the organised Control Centre tests always pay 0.
* **Fails closed.** A mistyped `RUMBLE_QUICK_*` value stops the match server at start with a clear message. A match server that falls silent for 45 s is treated as "off" by the platform, so players are never pointed at a vanished room. Creation failures back off 15 s.

## Settings (written by `init`, change with `wahala-hosted.sh quick on|off|status`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `RUMBLE_QUICK_MATCH` | `1` on a hosted beta (`0` in the bare compose file) | on / off |
| `RUMBLE_QUICK_MAX_HUMANS` | 16 | humans in one casual match (2-32) |
| `RUMBLE_QUICK_MAX_PLAYING` | 1 | casual matches playing at once (1-8) |
| `RUMBLE_QUICK_FILL_SEC` | 25 | wait after the first player (5-300) |
| `RUMBLE_QUICK_DURATION_SEC` | 180 | match length (60-600) |

`quick off` restarts the match server (a casual match in progress ends). `/metrics` shows `quickMatch` (state, created, closedEmpty, failures) and the Control Centre's state includes the same.

## What was verified, and what was not

* Unit and integration tests: the manager's rules (caps, pause, backoff, heartbeat, off, config typos), a real match server with real Ed25519 tickets (no ticket / wrong-room ticket refused, casual settings, ignored start/settings/rematch, one seat per account, auto-start, the next lobby), the platform routes (404 / 409 / 429, scope, stale expiry), the client controller.
* `validate-hosted.sh`: with **no test opened by anybody** a new guest sees Quick Match, gets a ticket, joins over real wss, a bare join and a party ticket are refused; opening a Control Centre test pauses it (409); closing the test restores it.
* **Not verified:** real phones in a Quick Match, 16 simultaneous humans in one casual room on a rented 2 vCPU server, and the match's CPU cost beside an organised test. A bot-filled room is about half a core in the earlier measurement; the cap of one casual match is deliberately conservative.
