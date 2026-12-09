# Free remote test from your MacBook (Cloudflare Quick Tunnel)

You host the game on **your own laptop** and invited players anywhere in Nigeria open a **temporary https address**. No paid server, no domain, no router settings, no Cloudflare account. When you close the Terminal window the address stops working.

**Who can get in.** Cloudflare itself asks every visitor for their **email address** and emails them a **one-time code**; only the addresses you listed are sent one (`cloudflared --allowed-mail`). Behind that, WAHALA! keeps its own three locks: a private link per tester, the WAHALA! invite code, and the match server's ticket. A stranger has to get through all four.

**Status of the evidence, read this first.** Everything on *our* side of the tunnel was tested on one machine, with two real browsers, through a local stand-in that behaves like Cloudflare (TLS at a made-up `*.trycloudflare.com` name, forwarding the way `cloudflared` does, and a model of the email check that refuses every page, API call and WebSocket without its cookie). **Not tested, because the build environment cannot reach Cloudflare:** the real email login, a real `cloudflared`, a physical phone, mobile data in Nigeria, a Mac. In particular **nobody has yet seen the real Cloudflare login work with this game's API calls and WebSockets**. Your first run is that test; section 9 is the exact list.

---

> **New: the Control Centre.** `npm run beta:tunnel` now also opens a founder-only page on your own Mac (127.0.0.1, never public) to pick
> 2 / 4 / 8 / 16 / 32 humans, watch the server, start and repeat matches and read a report per test, with no restart between capacities.
> The operating guide is [CONTROL_CENTRE.md](CONTROL_CENTRE.md). Everything below still applies; add **all** testers before you start (section 2).

## 1. What you need on the Mac (once, about 20 minutes)

> For the first two-person test with the Control Centre use [MAC_FIRST_TEST.md](MAC_FIRST_TEST.md): it names the branch to check out (`claude/wahala-mac-first-test-v1`; the `git checkout` line below is from the earlier tunnel-only work).

| Install | How | Check it worked |
| --- | --- | --- |
| **Docker Desktop** (free for personal use and small teams) | download from docker.com, open it, wait until it says "running" | `docker --version` |
| **Node.js 22** | download from nodejs.org | `node --version` shows 22 |
| **cloudflared**, current version (Cloudflare's free tunnel program) | Terminal: `brew install cloudflared` (install Homebrew first from brew.sh if you do not have it). Already installed? `brew upgrade cloudflared` | `cloudflared --version` |
| The project | Terminal: `git clone https://github.com/TundeLaniyan/wahala-game.git`, then `cd wahala-game`, then `git checkout claude/wahala-beta-tunnel-v1`, then `npm ci` | no errors |

Give Docker Desktop at least **4 GB of memory** (Settings, Resources). The first start builds the game services and takes **5 to 15 minutes**; every later start takes about a minute.

**Check that your cloudflared has the email check** (starts nothing, takes a second):

```bash
npm run beta:tunnel:check
```

It must end with `--allowed-mail is there` and `OK`. If it says `does not have the email option`, update (`brew upgrade cloudflared`) and run it again. **The test refuses to start with a cloudflared that cannot do the email check.**

## 2. Choose who may test (the allowed list)

The allowed list is the email addresses of the people you invite, **including your own**: add your own address first, or you cannot open your own test. The list is kept **only on your Mac** (in `ops/beta/tunnel-state/`, which Git ignores). The same list does two jobs: it is what Cloudflare is told (who is sent a code), and each address gets its own private link.

```bash
npm run beta:tunnel:testers -- add you@example.com ada@example.com bayo@example.com chidi@example.com
```

Use the address each person **actually reads their email on**: that is where Cloudflare sends the code.

See the list: `npm run beta:tunnel:testers -- list`. Remove someone: `npm run beta:tunnel:testers -- remove ada@example.com` (their private link stops working at once). **Cloudflare's list is fixed when the tunnel opens**: to let a *new* person in, add them and **stop and start again** (new address, new links). Removing someone also takes effect for Cloudflare only after a restart; their private link is dead immediately.

## 3. Start

```bash
npm run beta:tunnel
```

Leave that Terminal window open. It prints, in order: your Mac is ready; **cloudflared has Cloudflare's email check**; the game is built; the tunnel is open; the services are healthy; **24 protection checks passed**; and then
`PASS  Cloudflare's email check stops strangers ...`. That last line is the launcher's own test **from the public side**: it knocks on the real address as a stranger (a page request and a WebSocket) and requires that Cloudflare answers **and that nothing arrives at your Mac**. If anything got through, it says `FAIL`, shuts everything down and shares nothing.

Then a box titled **THE TEST IS RUNNING** with:

* **the website address** (looks like `https://word-word-word.trycloudflare.com`; it is **new every time you start**);
* a line `Lock 0, Cloudflare's email check: ON`;
* **one private link per tester** (the address plus `/__enter?k=...`);
* **the WAHALA! invite codes**;
* a health table and how to stop.

If any protection check fails, nothing is shared and the test shuts itself down with a message.

## 4. What to send each tester (two things, ideally in two messages)

1. **Their own private link** (from the box) and this: "Open it in **Safari or Chrome** (not inside WhatsApp or Instagram). Cloudflare will ask for your email address: type the address I have for you, then type the **one-time code** it emails you (check spam). After that the game opens."
2. **One invite code** and these instructions: "Tap PLAY ONLINE. Type the invite code when asked, choose a nickname, tap Friends/Party to play with a friend. Use Wi-Fi if you can: the first load is large."

Do not post links anywhere; each is theirs. More invite codes: `npm run beta:tunnel:invite -- new` prints a fresh one (give each code to one person). Withdraw one: `npm run beta:tunnel:invite -- revoke CODE`.

The four locks, in the order a visitor meets them: **(0)** Cloudflare's email check (a real one-time code to an address on your list); **(1)** the private link (a visitor without it gets a plain "private test" page and can reach nothing); **(2)** the invite code (no account without one); **(3)** the match server accepts only players who hold a ticket that the accounts service gave to an account.

## 5. Is everyone connected? What is happening?

In a **second Terminal window** (same folder):

```bash
npm run beta:tunnel:status
```

It shows: whether the Cloudflare email check is on, the services (all `running`/`healthy`), **rooms open, matches playing (limit 2), people connected**, per room how many people are connected and how many **reconnections and drops** happened, the number of **accounts and finished matches recorded**, and the entrance's recent traffic including how many strangers were **refused** (403 without a link, 421 wrong address, 429 too many requests) and **how many live game connections (WebSocket upgrades) were accepted**. If testers are playing and that number stays 0, the sockets are not getting through: see section 10.

For detail: `npm run beta:tunnel:logs -- rumble` (also `edge`, `platform`, `db`). Logs never contain passwords, tokens, invite codes, room codes or email addresses.

## 6. Stop

Press **Ctrl-C** in the window that is running it, **or** from any Terminal:

```bash
npm run beta:tunnel:stop
```

It closes the tunnel, removes the game services and empties the access list, then confirms `STOPPED`. Your data (accounts, results) is kept for the next start. If the confirmation is missing, open Docker Desktop and stop the project named `wahala-tunnel`.

## 7. Things that happen

| What happens | Effect |
| --- | --- |
| **The Mac sleeps or the lid closes** | the tunnel and the game stop for everyone. The launcher asks macOS to stay awake while it runs (`caffeinate`), but keep the Mac **plugged in** and the lid **open**. If it did sleep: stop and start again |
| **Your internet drops** | the tunnel closes (the launcher says so and shuts the test down). Matches in progress end. Start again when the internet is back |
| **You start again** | **new address**, so every tester needs a **new private link**, a **new email code**, and a fresh player (their old player lived at the old address; they type the invite code again and pick a nickname, an old nickname is already taken by the old player) |
| **A tester's phone loses signal for a few seconds** | the game reconnects to the same fighter inside 30 seconds; a computer fighter plays meanwhile |
| **More than 2 matches at once** | the third waits in a queue (the limit is deliberate: your laptop is the server) |
| **A tester's Cloudflare login runs out** (it lasts a while; how long is Cloudflare's decision) | the game stops reaching its servers; the tester reloads the page and enters a new code |

## 8. Honest limits

* **Cloudflare Quick Tunnels are for testing:** no guarantee of uptime, the address changes every run, and Cloudflare may change or stop the service. Do not use this for a launch.
* **The email check is Cloudflare's, not ours.** Cloudflare sees the addresses you list (it must, to email codes). The launcher passes them to `cloudflared` as arguments, so they are visible to `ps` **on your own Mac** while it runs; they are never written to a file in the project, a log, or Git. The launcher **never assumes** the option exists or works: it reads `cloudflared`'s own help text, refuses to start without it, and proves from the public side on every start that a stranger is stopped. How several addresses are passed (one option per address, or one comma-separated list) is read from that help text; if Cloudflare changes it, the worst outcome is that people are locked out or `cloudflared` refuses to start, never that the door opens.
* **Opting out.** `npm run beta:tunnel -- --without-cloudflare-email-check` runs with only our three locks, prints a warning, and shows it again in the summary and in `status`. Use it only for a short check of your own.
* **Latency and size.** Players in Nigeria reach a laptop through Cloudflare and your home connection, so your **upload speed** and your testers' signal decide how it feels. Nobody has measured that yet: the first real numbers are yours (the game shows a connection chip with its ping in milliseconds; write down what your testers see). What *was* measured, on one machine through the local stand-in: a browser downloads about **4 MB** to reach the invite screen and about **20 MB** for a whole session of two 3-minute matches (the 3D models and sounds load on demand); on this laptop the accounts service answered in a median 6 ms (95% under 21 ms) and room creation in about 45 ms, so the laptop itself is not the slow part. Do not read anything into the game's ping from that run: both browsers were drawing 32 fighters in software on a shared machine, which dominated it. Tell testers on mobile data about the size, and to use Wi-Fi when they can.
* **Your laptop is the server:** heavy use (a video call, a big download) slows the game for everyone.
* **Your testers' emails never leave your Mac** except to Cloudflare (for the codes). Nothing is sent to them by us. You send the links yourself.
* This is a **private test**: no ranked play, no payments, no free chat, no public matchmaking. The public GitHub Pages game is not involved and is unchanged.

## 9. Your first run: the real-Cloudflare tests only you can do

Nobody could run these for you. Do them in this order; each says what a pass looks like and what to send if it fails. **Do not invite anyone else until R1 to R7 pass.**

| # | Do this | A pass looks like | If it fails, send me |
| --- | --- | --- | --- |
| **R1** | `npm run beta:tunnel:check` | `--allowed-mail is there` and `OK` | the whole output, and `cloudflared --version` |
| **R2** | `npm run beta:tunnel:testers -- add YOUR-OWN-ADDRESS`, then `npm run beta:tunnel` | the run ends with **`PASS  Cloudflare's email check stops strangers`** and **THE TEST IS RUNNING** | the last 40 lines of the window (the launcher already blanks emails and tokens in its saved logs; still, read them before you paste) |
| **R3** | On your phone, **mobile data, Wi-Fi off**, open the plain address (no `/__enter...`) in Safari or Chrome | Cloudflare asks for an email address. Type one that is **not** on your list: **no code arrives** (the page may still say it sent one; that is Cloudflare's wording). Type yours: a **code arrives** (check spam) and you can enter it | what the page said at each step, and a screenshot |
| **R4** | After entering the code, open **your own private link** (from the box) in the same browser | the game page loads. If you land on the game's home page instead, open the private link again; it must now work | what you saw |
| **R5** | Tap **PLAY ONLINE**, type an invite code, choose a nickname | the nickname screen appears and your player is created. **This is the proof that API calls carry Cloudflare's cookie.** If you see "could not reach the server" or a spinner that never ends, API calls are being sent to the login page instead of the game | on a laptop browser, the same steps with the Developer Tools Console open (Safari: Develop menu, Show JavaScript Console; Chrome: View, Developer, JavaScript Console), a screenshot of the red lines |
| **R6** | With a second browser or a friend (also past the email check), make a party and start **Free-for-All** | both reach the same room, both show **VERIFIED**, you play, results match. Then run `npm run beta:tunnel:status`: **"WebSocket upgrades accepted" is above 0**. **This is the proof that WebSockets work together with Cloudflare's cookie.** Airplane mode for 15 seconds and back returns you to the same fighter | the status output, and what the game showed |
| **R7** | Ask one real friend, on **their own network and an address on your list**, to do R3 to R6. Also try an address that is **not** on the list | the friend gets in; the unlisted address gets no code | what happened for each |
| **R8** | Press Ctrl-C (or `npm run beta:tunnel:stop`), wait for `STOPPED`, then reload the phone page | the page no longer opens, and `ps aux \| grep cloudflared` shows no `cloudflared` | the output |

Between R2 and R8, `npm run beta:tunnel:status` should show `Cloudflare email check: on`.

## 10. If something goes wrong

| What you see | What to do |
| --- | --- |
| "MISSING Docker is installed and running" | open Docker Desktop, wait for "running", try again |
| "MISSING cloudflared" | `brew install cloudflared` |
| "this version of cloudflared ... does not have Cloudflare's email check" | `brew upgrade cloudflared`, then `npm run beta:tunnel:check`. Nothing was started |
| "This cloudflared does not accept the email option" (during start) | the same: update cloudflared. If it is already the newest, send me the output of `cloudflared tunnel --help` |
| `FAIL ... a stranger's request got through Cloudflare to this computer` | the email check is not working: the launcher has shut everything down. Do not share anything; send me the output |
| `FAIL ... could not confirm Cloudflare's email check` | the new address did not answer within two minutes: try again, or try another network (a phone hotspot works) |
| the tunnel gives no address within a minute | the launcher already retries with a different transport (`http2`); try another network, or `npm run beta:tunnel -- --tunnel-protocol http2` |
| cloudflared complains about a configuration file | move `~/.cloudflared/config.yml` away for the test, then try again |
| "a protection check FAILED" | nothing is shared and the test stops. Send the printed `FAIL` lines; do not work around it |
| a tester never gets the code | check spam; check the address is exactly the one on your list (`npm run beta:tunnel:testers -- list`); Cloudflare sends no code to other addresses |
| a tester passed the code but sees the "private test" page | they did not open their private link on this device, or the link is from an earlier run: send the current link |
| a tester sees the game page but "could not reach the server" | their Cloudflare login is missing or expired for API calls: reload, enter a new code. If it happens to everyone, that is test R5 failing: send me the Console screenshot |
| status shows 0 WebSocket upgrades while people are playing | test R6 failing: send me the status output and `npm run beta:tunnel:logs -- edge` |
| a tester sees "That invite code was not accepted" | check the code with `npm run beta:tunnel:invite -- list` |
| the first build fails | check your internet connection and retry; it continues from where it stopped |
| "The saved settings do not match the saved database" | you replaced the folder `ops/beta/tunnel-state` but the old test database is still in Docker: `npm run beta:tunnel -- --reset-data` (deletes the test accounts and results only; testers and invite codes are kept) |

## 11. What was tested, and what was not

`npm run test:beta-tunnel-e2e` (developer command, needs root and Docker; it does not need cloudflared or the internet) starts the real launcher in test mode and records its results in `docs/measurements/beta-tunnel/`. **54 checks, 0 failed** on the final run (including the email-check areas below).

| Area | What was proved |
| --- | --- |
| **Cloudflare email check: refusing an old cloudflared** | a fake `cloudflared` without `--allowed-mail` fails `check` with an instruction to update, and `start` refuses **before** building or starting anything (no settings, no containers); one that lists the option passes |
| **Cloudflare email check: fail closed** | a stand-in whose check is silently NOT applied is caught by the launcher's outside probe: it prints FAIL, shuts everything down, leaves no container and no run state |
| **Cloudflare email check: stack of locks** | through the stand-in's access model: every page, API call and WebSocket upgrade without the Cloudflare cookie ends at the login (302), even with a real private link; an address not on the list gets no cookie; none of those requests reached the entrance (its log gained nothing); with the cookie but no private link the entrance still refuses (403) |
| **Cookies, API and sockets together** | two real browsers carrying the Cloudflare cookie complete the whole game (below): pages, account and matchmaking API calls, and WebSocket handshakes, all accepted; the entrance counted the accepted WebSocket upgrades |
| **Launcher** | one command starts PostgreSQL, the accounts service, the match server and the entrance, waits until they are healthy, runs its own 24 protection checks, and prints the address, a private link per tester and the invite codes |
| **Strangers** | without a private link the page, the API, the room endpoints, the ticket keys and the game files all answer 403 with a plain page; a made-up link is refused; guessing links is rate-limited (429) |
| **Invite and tickets** | with the link but no invite code an account cannot be made; raw room creation without a platform ticket is refused by the match server; quick play is closed |
| **Never public** | `/admin`, `/internal`, `/metrics`, `/ready`, `/debug` answer 404 even with full access; no secret, invite code or access token appears in `docker inspect` or in any service log; no tester email appears in a service log or in the saved launcher log; the entrance blanks Cloudflare's verified-email header and token before the services behind it |
| **Ports** | only the entrance publishes a port, on 127.0.0.1 only; PostgreSQL, the accounts service and the match server publish none |
| **Limits** | room-creation flooding is cut off (429); at most 2 matches playing, a CPU budget and mandatory tickets are in force; the visitor's real address (from Cloudflare's header) is what the limits and the logs see |
| **Page and sockets** | the page finds its servers from its own address at run time (`wss://` and `https://`, nothing fixed, no localhost), the audio and game files load, the service worker is never cached long |
| **Operator commands** | adding a tester gives a working link at once, removing one stops it at once, a new invite code works and the first still does |
| **Two real browsers** | invited onboarding, nicknames, friends, party, a private **Free-for-All with 32 fighters** (2 people, 30 computer fighters), quick signals, a dropped connection and the 30-second **reconnection** to the same fighter, identical results on both, the match recorded by the match server, **Team Rumble**, a **second match**, back to the room lobby; a visitor with a link but no invite code, a stranger with no link and a stranger who never passed the email check are all refused, also by raw requests and by a raw WebSocket |
| **Shutdown** | `npm run beta:tunnel:stop` exits 0, leaves no container and no network, closes the address and empties the access list |

**Not tested, so not claimed:** Cloudflare's real network and a real `cloudflared`; the **real email login** (a stand-in models its effect, a one-time code cannot be typed by a test); that Cloudflare's login accepts this game's API calls and WebSocket upgrades with its real cookie (the stand-in proves our client sends the cookie, and refuses everything without it; the real behaviour is section 9, R5 and R6); the exact option syntax of the installed cloudflared (the launcher reads it from the help text and the outside probe proves the result); a physical phone; mobile data or any Nigerian network; a Mac (the launcher is plain Node and Docker Compose, but it has only run on Linux); latency across the internet.
