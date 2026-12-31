# First real two-person test on the MacBook Pro (M1 Pro, 16 GB)

One page for **one test**: exactly **two humans and 30 server bots** (the *2-Player Test* of the [Control Centre](CONTROL_CENTRE.md)). It uses the free Cloudflare tunnel of [BETA_TUNNEL_TESTING.md](BETA_TUNNEL_TESTING.md). Nothing here costs money, deploys anything or touches the public game on GitHub Pages (that is published only from `claude/wahala-stitch-uiux-v1` by CI; this branch is never merged or published by anything in this document).

> **What this does and does not prove.** It is the first physical-device test. Until you have done it, **no** capacity is physically validated. The 4, 8, 16 and 32-human sizes have only been run with *simulated* network clients in a Linux sandbox; they are **not** physically validated, and nothing here changes that.

## 1. Is the Mac ready?

Nobody can see your Mac from here, so this is a list, not a claim. The launcher checks every line itself at the start and prints `MISSING ... Fix: ...` for anything absent (nothing is started until all are fine).

| Needed (once) | How | Check |
| --- | --- | --- |
| **Docker Desktop** for Apple silicon, running, with at least 4 GB of memory (Settings > Resources: look, do not assume; the whole stack is limited to under 3 GB) | docker.com, open it, wait for "running" | `docker --version` and `docker compose version` (2.24 or newer) |
| **Node.js 22** | nodejs.org | `node --version` shows `v22...` |
| **cloudflared**, current | `brew install cloudflared` (Homebrew: brew.sh), or `brew upgrade cloudflared` | `cloudflared --version` |
| **This project, on the right branch** | see below | `git log -1 --oneline` |
| An **email address you read** for yourself and one for the other person | their own, not a shared one | Cloudflare emails each of you a code |

```bash
git clone https://github.com/TundeLaniyan/wahala-game.git
cd wahala-game
git checkout claude/wahala-mac-first-test-v1
npm ci
npm run beta:tunnel:check
```

The last command must end with `--allowed-mail is there` and `OK`. (The real, current `cloudflared` was checked for that option here: version 2026.12.0, `--allowed-mail`, "allowed to access a protected Quick Tunnel". Homebrew may carry an older build; if the check says the option is missing, `brew upgrade cloudflared`. **The launcher refuses to start without it.**)

Apple silicon: the game services run as Linux/arm64 containers built on your Mac by the first start (**plan 15 to 25 minutes the first time**; later starts take about a minute). The three base images (`node:22-slim`, `postgres:16`, `nginx:1.28-alpine`) were confirmed to publish `linux/arm64` in Docker Hub's tag listing, and the npm lock files hold the macOS and Linux arm64 native packages the build needs (esbuild, rolldown, lightningcss, sharp). That is reading, **not running on a Mac**.

## 2. Who may enter

Add **your own address and the other person's**. The list lives only in `ops/beta/tunnel-state/` (private, never committed). Cloudflare reads it **once, when the tunnel opens**, so add both people **before** you start.

```bash
npm run beta:tunnel:testers -- add you@example.com them@example.com
```

## 3. Start

**Double-click** `Start WAHALA Test.command` in the project folder (first time: right-click > Open; if macOS says it cannot be opened because it lacks permission, in Terminal: `chmod +x "Start WAHALA Test.command"`). **Or**, in Terminal in the project folder:

```bash
npm run beta:tunnel -- --hide-credentials
```

Keep that window open. A good start ends with `PASS  Cloudflare's email check stops strangers` and the banner **THE TEST IS RUNNING**.

* **Control Centre:** it opens in your browser by itself, at **`http://127.0.0.1:18091/`** (this computer only; the address is followed by a private key that the browser holds, `?k=...`). To open it again: `npm run beta:tunnel:panel` in a second Terminal window.
* **Website for the testers:** a temporary `https://word-word-word.trycloudflare.com`, new at every start. Nobody can use it without their own private link.
* The window shows **no** private links, invite codes or Control Centre key (`--hide-credentials`). Use the Control Centre's **Testers > Copy invitation** for each person: it gives that person's own link and own invite code in one message. Send each message privately to that person only.

> **Testing Career XP?** Career XP and public quick play are OFF in every normal start above. The supervised XP test (its own start command, backup and reset) is in `docs/CAREER_STAGE_B.md` section 8.

## 4. The test, step by step

| # | Do | You should see | Write down |
| --- | --- | --- | --- |
| 0 | *(Optional rehearsal, 5 minutes, not part of the acceptance.)* In the Control Centre press **Simulated test** for 2 players | a report marked **SIMULATED** | whether the first build and the stack work on this Mac. It proves nothing about people or phones |
| 1 | Press **2-Player Test (Connectivity)** | a test room: target 2 humans + 30 bots | |
| 2 | **Each person**, on their own device: open **their own** private link; Cloudflare asks for their email and sends a code; enter it; the game opens | the game's home page | each person's device and browser |
| 3 | Tap **PLAY ONLINE**, type **their own** invite code, choose a nickname, **Join the test session**. Tick **share performance details** (off by default: it is what gives you ping and frame rate; both should tick it) | the controlled lobby: "N of 2 connected", no Start button for players | any error text |
| 4 | Each person presses **Ready** | the Control Centre shows **2 of 2 connected, 2 ready** | |
| 5 | Press **START** (the strict one). Do **not** use *Start with fewer humans*: it files the test as INCOMPLETE | countdown, then the match | |
| 6 | Both players move and use both buttons for a minute (A tap = generator, B tap = the context special). **Each person says what they see of the other**: does the other fighter move at once? does a generator appear for both? | both screens agree | the delay you feel, anything that jumps |
| 7 | **Disconnect and reconnect**, about 30 to 60 s into the match, on the *other person's* device: airplane mode on for 15 seconds, then off. **Never** switch off the Mac's Wi-Fi: the Mac is the server and the tunnel | after about 5 s a bot plays that fighter; when the connection returns (inside 30 s) the same fighter is theirs again | how long it took to be back |
| 8 | The match ends; the results show on both | results on both screens | |
| 9 | In the Control Centre press **Return to lobby** (same room, same people). Everyone presses **Ready** if asked. Press **START** again. **Do not stop or restart anything.** | a second match in the same room | |
| 10 | After the second match, open **Reports and history** and download both reports (`Markdown` and `JSON`) | two reports, evidence **real**, 2 humans + 30 bots | the verdicts |
| 11 | Press **Safe stop** in the Control Centre (see section 6) | `STOPPED` | |

**The test passes** only if, for **both** matches: both people were connected and ready, the match started and finished, both could move and interact in real time, the reconnection worked, the room returned to the lobby, and the report says **evidence: real** and does not say INCOMPLETE. A verdict of WARNING is a result, not a failure: read its reasons.

**Where the measurements come from.** Server CPU, memory, tick rate, step times, traffic, drops and reconnects are measured by the match server and Docker on your Mac. Ping, frame rate and jitter appear **only** for a player who ticked *share performance details*. Your home internet speed is **not** measured, and the report says so. Reports are in `ops/beta/tunnel-state/tests/<id>/` (private) and are written without emails, links, invite codes or room codes; read one before you send it.

**Where to play from.** Ideally each person on a **phone or another computer**, not in a browser on the Mac that runs the server: the game's own drawing then competes with the server for the Mac's processor, which spoils the measurement (this is a plausible reading of the one slow real-browser report from the sandbox, not a proven one). If you must play on the Mac, say so in your notes.

## 5. What is and is not exposed on this first run

* **Nothing is deployed or published.** No GitHub Pages change, no hosting, no account. The tunnel address exists only while the window is open.
* **Control Centre:** listens on `127.0.0.1` only, needs a private key per run, and refuses requests that do not come from itself. It is not reachable through the tunnel (the launcher probes the public address before it prints anything, and stops everything if it is).
* **Ports:** the only two the Mac opens are `127.0.0.1:18080` (the game's entrance) and `127.0.0.1:18090` (the Control Centre's link to the match server): loopback only, nothing on the Wi-Fi.
* **Before anyone gets in, four locks:** Cloudflare's email code, the personal private link, the personal invite code, and a signed ticket for the room. The launcher refuses to start without the first (it will not run with an old `cloudflared`, or with an empty list).
* **Not printed:** with `--hide-credentials` (the double-click file and the command above) the Terminal shows no emails, links or invite codes. Without the flag it prints them: do not use that while screen sharing.
* **Still on your screen:** the Control Centre's *Testers* page shows emails, links and codes, and *Reveal* shows the room code. Do not screenshot or share those pages; do not paste a Control Centre address that contains `?k=`.
* **Never send** the folder `ops/beta/tunnel-state/` (secrets, tester list). It is git-ignored.

## 6. Stop everything safely

Any one of these (they end in the same place):

1. **Control Centre > Safe stop** (it asks first if people are connected or a match is running).
2. **Ctrl-C** in the launcher window (closing the window does the same).
3. Another Terminal window: `npm run beta:tunnel:stop`.

Wait for `STOPPED: the tunnel is closed, no game service is running, the entrance port is closed.` Then check for yourself:

```bash
docker ps          # no container whose name starts with wahala-tunnel
pgrep -l cloudflared   # prints nothing
```

Your data (accounts, reports) is kept for the next start. If anything is left, Docker Desktop > Containers > stop the project `wahala-tunnel`. Starting again gives a **new address**: everyone needs a new private link and a new email code.

## 7. Known risks (read before you judge a result)

| Risk | What is known |
| --- | --- |
| **Tunnel suite 53 of 54** | `npm run test:beta-tunnel-e2e` (a developer test, not part of your test) gives **53 of 54** checks in the Linux sandbox: "live game sockets were accepted through the email check" saw **3** WebSocket upgrades where the check wants at least 4. The same suite on the base commit `a53ff42`, without any Control Centre work, gives the **same 53 of 54, 3 upgrades**, so it is not caused by this work; two browsers simply opened fewer sockets in a slower sandbox than in the recorded 54 of 54 run (8 upgrades, 2026-11-28). The check was **not loosened** and the recorded result was not edited. Your real test answers the question for real: after step 4, `npm run beta:tunnel:status` must show **WebSocket upgrades accepted** above 0. |
| **Second match, audio / HUD** | CI sometimes fails `e2e/audio.spec.ts` "a match plays its arena track ...": the **second** match of one browser session never shows its HUD within 120 s. **Unexplained and open** (`docs/CI.md` "Known intermittent browser failures"; `docs/DECISIONS.md` FC-6, FC-8, CC-12): no code cause found, nothing weakened, not reproduced on a normal machine (8 of 8 passes). The evidence points at the page's main thread being starved in CI's software-rendered browsers, not at the server (the server's second match, in the same room, is covered by its own tests and by the 87-check run). **On a device, if step 9's loading screen never ends:** reload the page and join again, then write down the device, browser and time. That is a finding, not a mistake of yours. |
| **Optional two-browser online test in CI** | `e2e/rumble-online.spec.ts` "two real browsers ... reconnect, identical results" (job *Online e2e (two browsers, not required)*, not part of the CI gate) passed in the push runs 369, 370 and 371 and **failed in both attempts of the pull-request run 372** at the touch step after the reconnection (`stick-zone` not found). In the log the reconnection itself **succeeded** in both browsers (bot played meanwhile, "reconnection successful") and the pages reported 12 to 37 second main-thread stalls under software rendering (4-core runner), the same kind of starvation as the second-match failure above. No file this branch changes is involved (nothing under `src/`, `server/` or `e2e/` differs from the delivered commit). Not explained further and not weakened. Your real reconnect step (step 7) is the real answer. |
| **Nothing here has run on a Mac, with real Cloudflare, on a phone or with a remote human** | The launcher, the Control Centre and the stack are plain Node and Docker Compose and have run on Linux only. The email check was proven against a local stand-in; the real one is proven by your first start (`PASS Cloudflare's email check stops strangers`) and `docs/ops/BETA_TUNNEL_TESTING.md` section 9 (R1 to R8). Do those in that order before trusting anything else. |
| **Server timing in the rehearsal on this exact build** | The simulated 2 + 30 test (headless clients, **not** people) was run twice through the Control Centre on this build in a 4-vCPU Linux sandbox (`docs/measurements/mac-first-test/`). Both runs completed everything (2 humans, 30 bots, 32 results, back to the lobby, 0 disconnections, no errors, server CPU about 39 % of one core, memory about 160 MB) and **both were filed FAIL on server timing**: simulation step p99 50.9 ms and 57.5 ms against a limit of 16 ms, lowest tick rate 46 Hz and 57 Hz, 4 and 1 dropped ticks. The delivery's own recorded run of the same configuration in an earlier sandbox was a WARNING (12 ms, 0 dropped). The match server and platform code in all of these runs is **byte-identical** (nothing under `server/`, `player-platform/`, `src/` or `ops/` differs between the delivered commit and this branch), so the difference is the machine, not the code, but that is an inference: no controlled comparison was made. The numbers say nothing about a MacBook. **If your first report is a FAIL or WARNING on step time, read the server CPU lines beside it, close other apps and play from other devices; do not loosen the limits to get a PASS.** |
| **One slow sandbox report** | The only real-browser report in the sandbox was **FAIL** (step p99 27.5 ms, ping around one second) with two software-rendered Chromium windows on the same few cores as the server. Not tuned away. It is why section 4 asks you not to play on the server Mac. |
| **Quick tunnel limits** | Free, temporary, no service promise. The address changes at every start. Cloudflare's list is read once at start (add people first). If the Mac sleeps (the launcher holds it awake with `caffeinate`; keep it plugged in and the lid open) or the internet drops, the test ends for everyone: stop and start again. |
| **Capacity** | The server allows 2 matches at once and one active test match. Nothing measured so far says what a MacBook on a home connection can carry. The first test says only whether **2 humans + 30 bots** works. |

## 8. After the test: send back

The two `report.md` files (or the JSON), a line per person (device, browser, network), your answers to the **Write down** column, and the output of `npm run beta:tunnel:status` taken before stopping. If something failed: the last 40 lines of the launcher window (it blanks emails and tokens in its saved logs; read them before you paste).
