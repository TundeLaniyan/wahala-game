# Hosted beta: monitoring, the Control Centre and the reports

Nothing paid, nothing third-party: everything below is already in the stack or is a file on the server's disk. It reuses the Control Centre built for the MacBook tests (`docs/ops/CONTROL_CENTRE.md`); the only change is where it runs.

## What is watched, and where to read it

| You want to know | Where it is recorded | Read it |
| --- | --- | --- |
| Humans / bots in the room, room and match state | match server `/metrics` (`rooms`, `playingRooms`, `humans`, `connectedHumans`, bots, phase) → control plane → Control Centre live view; one line per minute in `samples-*.ndjson` | Control Centre; `state/samples/` |
| WebSocket connection **failures** | match server `limits.refused` (by reason: origin, capacity, rate, ticket) and the edge access log (`GET ws_or_other` with 4xx/5xx), counted per test in the report (`edgeRefused`, `edgeServerErrors`) | report "Errors"; `wahala-hosted.sh logs edge` |
| **Reconnection** success | `drops`, `reconnections`, `botTakeovers` (a replacement bot played while the player was gone) | report "Network → Disconnections: reconnected N (100 %)"; samples |
| CPU and memory | `cpuPct`, `rssMb`, event-loop delay (`loopP99Ms`) of the match server; `docker stats` of every container (CPU %, memory vs limit) every second during a test | report "Server" and "Container …" lines; samples |
| Simulation timing | tick rate (target 60 Hz), dropped ticks, step time p99 (budget 16.7 ms), timer lateness p99 | report "Server"; `stepP99MsMax`, `latenessP99MsMax`, `droppedTicks` in samples |
| Client performance | optional, **opt-in** telemetry the tester's page sends (frame rate, round trip, page errors, device); never required | report "Network → Round trip" and "Devices" (marked "not available" if nobody shared) |
| Platform health | platform `/metrics` (requests, 5xx, rate-limited, p95, DB pool waiting) → samples `platform{…}` | samples; report |
| Crash and error logs | `docker logs` (JSON lines, rotated 10 MB × 5 per container, so logs cannot fill the disk); container restart counters in each report (`containersRestarted`); alert lines from the monitor | `wahala-hosted.sh logs [service]`; `report` archive |
| Tester feedback (optional) | **no feedback form is built** (that would be a new feature and a data-protection question); the opt-in telemetry covers device facts; free-text feedback is best collected by you from the group (chat) and saved next to the test's report folder | `state/tests/<test-id>/` |

Every figure the match server can export is already there; the hosted profile only adds **persistence** (the sample file) and the **public self-check**.

## Persistent, downloadable record

- `state/samples/samples-YYYY-MM-DD.ndjson`: one JSON line a minute, kept 30 days (`SAMPLE_SECONDS`, `SAMPLES_KEEP_DAYS`), mode 0600. Fields: `at, uptimeSec, cpuPct, rssMb, loopP99Ms, rooms, playingRooms, humans, connectedHumans, stepP99MsMax, latenessP99MsMax, droppedTicks, drops, reconnections, botTakeovers, kicks, invalidMessages, matchesStarted, matchesFinished, refused{…}, platform{rssMb, requests, errors5xx, rateLimited, p95Ms, dbWaiting}`. They survive restarts (the file is on the persistent state folder, appended).
- `state/tests/<test-id>/`: per test, `report.md` (human), `report.json` (machine), `report.csv`, `samples.ndjson` (every 1–2 s during the test), `docker.ndjson`, and `history.csv` across tests. Verdicts: PASS / WARNING / FAIL / INCOMPLETE.
- `wahala-hosted.sh report` packs the samples, the test reports and a status snapshot into one `tar.gz` after scanning it for secret values (it refuses to write if one is found). Download with `scp`.
- Disk use is small (the samples are about 0.5 MB a day); `wahala-hosted.sh status` shows free disk and the monitor raises an alert line before it is full.

## Alerts

The monitor container checks the match server and platform health, the rules in `ops/monitoring/rules.mjs` (memory, CPU, refused-connection bursts, drops), the nightly backup's age, the certificate's expiry and free disk, and writes an alert line to its log (and to the webhook, if set; a repeat of the same alert is held back for 5 minutes). Optionally set `BETA_ALERT_WEBHOOK` in `state/beta.env` to a Slack- or Discord-compatible webhook URL (free) to be pinged; it is empty by default and nothing leaves the server unless you set it.

## The Control Centre in hosted mode

- Runs as `wahala-hosted.sh panel` on the server, listening on **127.0.0.1 only**; you reach it with `ssh -N -L 18077:127.0.0.1:18077 you@server`. The panel header reads "Hosted server up" and "Admin over SSH only".
- Own secret: `state/secrets/panel_token` (random, 0600, persistent, never printed to logs). Requests need the token cookie, a loopback `Host`, a same-origin `Origin` and an `x-wahala-panel` header; anything else is refused (verified: no token → 401, foreign Host → 421).
- It talks to the match server's control plane (port 2568, a second bearer token) through the loopback-only `control-bridge`. The edge has no route to either: `/control`, `/admin`, `/internal`, `/metrics`, `/ready`, `/debug` are 404 from the internet (`wahala-hosted.sh check` proves it, from outside).
- Simulated-client runs happen **inside** the server's private Docker network and are labelled SIMULATED in the report; the verdict applies to the machine they ran on.
- If the SSH tunnel drops, nothing stops: tests and the server run on the machine; reconnect the tunnel and the live view returns.

## Quick Match and the HTTPS entry in the record

* `/metrics` of the match server includes `quickMatch` (`state`, `humans`, `created`, `createFailed`, `closedEmpty`, `announceFailed`); `wahala-hosted.sh quick status` shows the settings.
* The admin gate appends every sign-in, refusal and change to `state/logs/admin-audit.ndjson` (`admin-web log [N]` shows the tail; the downloadable `report` does not include it because it names addresses). It contains no password, code, cookie or token (tested; the leak check scans the logs folder).

## What is not covered

No uptime pings from outside (use a free external pinger such as the provider's own status check on `https://beta.example.com/health` if you want one; it is not set up here), no long-term time-series store, no phone-side crash reporting beyond the opt-in page errors. All can be added later; none is needed for the first supervised tests.
