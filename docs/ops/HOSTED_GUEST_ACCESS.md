# Hosted beta: how a guest gets in

The flow a tester sees: **open the website → choose a nickname → join the room → play.** No account, no email, no password to remember or to leak. Behind that, every step is authorised by the server.

## The three admission modes

Set with `ops/hosted/wahala-hosted.sh access open|link|invite` (restarts only the platform; players already in a match are not affected).

| Mode | Who can create a guest | Use it for | Risk |
| --- | --- | --- | --- |
| `link` (**recommended default for the first real tests**) | someone who opens a join link `https://beta.example.com/#join=CODE` (the page reads the code, removes it from the address bar and sends it only to the sign-up call) | a known group of testers; you can revoke a link and nobody else is affected | whoever holds the link can sign up until you revoke it (`link revoke CODE`) |
| `invite` | someone who types a code you gave them | same, for people who cannot open links | same, plus typing errors |
| `open` | anyone who can reach the address: a nickname is enough | a public, organised test where you do not know the people | strangers can create guest accounts: bounded by the caps below |

**There is no universal password.** The only shared thing is a randomly generated, revocable code (`wb-` + 64 random bits); the Control Centre's own simulated clients have a different, separate code. The URL fragment (`#join=…`) is never sent to any server by the browser, so it does not appear in the edge or platform logs.

## What a guest can and cannot do (all enforced on the server)

Always, in every mode, on the hosted profile (`PLATFORM_TICKET_SCOPE=test-session`):

- A guest account is a nickname plus a random id. It has no email and no password; the only way to open it on another device is a recovery code the player asks for, which is shown once. It expires with its refresh token.
- The match server **requires a signed ticket for every join** (`RUMBLE_REQUIRE_TICKET=1`). Tickets are Ed25519-signed by the platform, live 2 minutes, are bound to the room and the player, and can be used once. Knowing a room code gets you nothing.
- A guest can get a ticket **only for the test room you opened in the Control Centre** (`POST /v1/test-session/ticket`). A ticket for a room of their own (a party host) returns `403 forbidden`. So strangers cannot spin up private rooms and consume the server's two playing-room slots. (`PLATFORM_TICKET_SCOPE=all`, the default elsewhere, would allow it: the hosted profile pins `test-session`, and a typo in the setting stops the platform from starting instead of silently widening access.)
- Server-side limits stay on in every mode: per-address request limits at the edge; per-address and per-account limits in the platform; the match server's own per-address connection/room caps and message-size and rate guards; at most 2 playing rooms.
- `open` mode adds a **global hourly cap** on new guests (`PLATFORM_GUEST_HOURLY_CAP`, default 300; `0` turns it off). When it is reached the sign-up answers `429 rate_limited` with a retry time; existing guests and the founder are not affected. A refused invite does not spend the shared budget, so someone guessing codes cannot use up your capacity.
- Names are filtered on the server (the existing name rules); nothing a guest sends can reach the admin or control interfaces, which are not routed at all from outside.

Admin access is separate and unchanged: the Control Centre (loopback, SSH tunnel, own token) and the platform admin token (never in the browser, `404` at the edge). A guest link gives no admin ability of any kind.

## Quick Match: playing without an administrator

Admission (above) decides who may create a guest. **Quick Match** decides where that guest can go without you: into the one casual lobby the **server** keeps open ([HOSTED_QUICK_MATCH.md](HOSTED_QUICK_MATCH.md)). The platform issues a ticket only for the room the match server announced; the guest still cannot create a room, pick settings, start a match or get a party ticket (`PLATFORM_TICKET_SCOPE=test-session` is unchanged). Casual matches pay Career XP only while you have it switched on (`career on`). While you have an organised test open, Quick Match pauses. The organised 2 / 4 / 8 / 16 / 32-human tests stay in the Control Centre, are zero-XP, and run as before.

## Private rooms, Career XP and the team modes

All three are in this branch since the release-candidate integration, each behind an operator switch:

| Switch | Default | What it does |
| --- | --- | --- |
| `rooms on / off` | off | lets a player open a **private room** and share its code (`PLATFORM_TICKET_SCOPE=all`). Refused while admission is OPEN: strangers could use up the match slots (finding H1). `access open` turns it off again. Squad Skirmish and Hold the Junction are chosen inside a private room. |
| `career on / off` | off | pays Career XP for real matches (`PLATFORM_CAREER_ENABLED`). Control Centre tests always pay 0. Keep it off in capacity tests. |
| `lockout balanced / baseline` | balanced | the close-attack lockout of the two team modes; `baseline` is the rollback (decision RC3). No other mode reads it. |

## Operating it

```bash
ops/hosted/wahala-hosted.sh access link          # recommended
ops/hosted/wahala-hosted.sh link new             # prints https://beta.example.com/#join=wb-…  → send to ONE group
ops/hosted/wahala-hosted.sh link list            # the links in circulation (never the simulated-client code)
ops/hosted/wahala-hosted.sh link revoke wb-…     # withdraw one; people already signed up keep their (nickname-only) guest account
ops/hosted/wahala-hosted.sh access open          # for an organised public test; watch the Control Centre for sign-up refusals
ops/hosted/wahala-hosted.sh access               # shows the current mode, cap and ticket scope
```

To close the door completely without stopping anything: `access invite` and revoke every link (the last real code cannot be revoked by mistake; the tool refuses).

## Threat model in one table

| Threat | What stops it |
| --- | --- |
| Someone guesses a room code | Join needs a signed, single-use, 2-minute ticket bound to that room |
| Someone scripts thousands of guest sign-ups (`open`) | Per-address sign-up limit, global hourly cap, edge rate zones; the match server's playing-room cap means extra accounts cannot create extra matches |
| A guest tries to host a room of their own | `403` on the ticket route (ticket scope), unless you switched `rooms on` for a coded group |
| A leaked join link | Revoke that one code; nothing else changes. The page strips it from the address bar |
| A tester reads secrets from the page | Verified by `ops/hosted/leak-check.mjs` over the page, logs and containers: no server secret value anywhere |
| A tester finds the admin paths | `/control /admin /internal /metrics /ready /debug` are 404 at the edge (checked by `wahala-hosted.sh check`); the Control Centre is not on a public port at all |
| Cookies / CORS abuse from another website | Origins are an allow-list (`GAME_ORIGINS`); the platform uses bearer tokens, not cookies |

What this does **not** do: it cannot tell a human from a script that behaves like one on the open mode, and a person can sign up repeatedly to get several nicknames (up to the caps). Both are acceptable for a short organised test; neither is acceptable for a public launch, which needs real accounts, a bot-detection step and moderation (out of scope here).
