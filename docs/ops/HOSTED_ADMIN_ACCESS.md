# Hosted beta: managing tests from your phone (HTTPS sign-in)

**The gap this closes.** The Control Centre used to be reachable only through an SSH tunnel from a laptop. Now the same panel can be opened from any phone browser at `https://beta.yourdomain.com:8444/` after a **real sign-in**: a generated password plus a one-time code from an authenticator app. The **SSH tunnel still works exactly as before** and is the fallback.

## What it is

The Control Centre is unchanged and still listens on `127.0.0.1:18077` only. A small **gate** (`scripts/hosted/admin-gate.mjs`, no new dependencies) is the only public thing in front of it, on its own TLS port (default 8444, same certificate and host name as the game, so no extra DNS). It runs inside the same `wahala-hosted.sh panel` process (or the systemd unit), so it needs no laptop: the panel and the gate run on the server.

Every request goes through these locks, in order:

1. **Host** must be this server's name and port (otherwise 421).
2. **Sign-in** with user name + generated password + the current 6-digit code (TOTP, RFC 6238; tested against the RFC vectors). Each code works **once** (replay refused), with one 30-second step of clock drift allowed.
3. **Session**: 256-bit random, `__Host-` cookie, `HttpOnly; Secure; SameSite=Strict`, 30 minutes idle / 12 hours absolute, at most 5 per user; removing or demoting a user ends their sessions on their next request.
4. **Origin**: every change must come from this same site (Origin or `Sec-Fetch-Site`), plus the panel's own `x-wahala-panel` header; the sign-in form is Origin-checked too (no login CSRF).
5. **Role**: `owner` may do what the panel offers (open a test, start, kick, run the simulated harness, manage testers); `viewer` may only read the monitoring pages (no testers, no invite codes, no change). **Nobody can stop the panel over HTTPS** (`/api/infra/stop` is SSH-only), so a slip on a phone can never lock you out.
6. The panel's own token is added by the gate on the way through; the browser never sees it, and the panel's own cookie is dropped.

**There is no universal, default, shared or public credential.** Passwords are never chosen by a person: `admin-web add` generates 20 symbols (100 bits) and shows them once; only an scrypt hash (N = 32768) is stored (`state/secrets/admins.json`, 0600). A wrong password, a wrong code and an unknown user get the same answer in the same time (a dummy hash is checked for unknown names). Limits: 6 failures per address / 15 min, 8 per user / 15 min, 150 for everybody / 10 min, each followed by a block. Every sign-in, refusal and change is appended to `state/logs/admin-audit.ndjson` (0600): time, address, user, event, path, status; **never** a password, code, cookie, token or even a mistyped user name. The leak check treats the hashes and authenticator keys as secrets.

## Set-up (about 10 minutes, once, after the server is up and the real certificate is in place)

```bash
ops/hosted/wahala-hosted.sh admin-web enable            # switches it on (port 8444) and tells you what else to do
ops/hosted/wahala-hosted.sh admin-web add YOURNAME      # prints the password and the authenticator key ONCE
# optional, a read-only helper:  admin-web add FRIEND --role viewer
```

1. Save the password and the authenticator key in your password manager at once; add the key to an authenticator app on your phone ("enter a setup key", time-based, 6 digits), or open the `otpauth://` link the command prints on the phone that has the app.
2. Open **TCP 8444** in the provider's firewall (the game's 443 and 80 are already open). Keep **18077 closed**.
3. Restart the panel so the gate starts (`systemctl restart wahala-control-centre`, or run `wahala-hosted.sh panel` in tmux). Install the unit from `ops/hosted/systemd/` so it survives reboots.
4. On the phone: `https://beta.yourdomain.com:8444/`, sign in, and you have the same Control Centre (presets 2 / 4 / 8 / 16 / 32, open the test, share the join link, start, read the report). The layout is responsive (the panel's own phone styles; checked at 390 px width).

Day to day: `admin-web status | list | log [N] | reset NAME | remove NAME | disable`. Lost phone: `admin-web reset NAME` (new password and key; the old ones stop working), or `remove`.

## Limits you should know

* **Use the real certificate.** With the temporary self-signed one, browsers warn; do not teach yourself to click through warnings. The gate reloads the certificate files when they change (renewals), no restart needed.
* A per-address lockout is bypassable by someone with many addresses; the per-user and global limits, 100-bit passwords and one-time codes cover that, at the price that a determined attacker could keep **locking out the owner for 15 minutes at a time** (SSH remains the way in; the audit log shows it).
* If someone steals **both** your password and a phone with the authenticator, they are you. Passkeys/WebAuthn would be stronger and are a sensible next step; they were not added to avoid a new dependency in an unreviewed security path.
* The gate speaks plain TLS on its own port; it is not behind Cloudflare. Put it behind an access proxy (Cloudflare Access, Tailscale) if you want a second wall; the code does not need to change.
* An `admin.yourdomain.com` host name on 443 would be neater than port 8444; that needs a second certificate name and an edge route to the host, and was not done.
* Not verified here: a real domain with a real certificate, real phone browsers and a real authenticator app (the code is verified against RFC 6238 vectors and the rehearsal drives the real panel over real TLS with a self-signed certificate).

## Tests

`tests/ops/admin-gate.test.ts` (TOTP vectors, replay, password handling, user file, limiter, sessions, roles, and the gate in front of a stand-in panel: generic refusals, no secret in the audit log, Origin and role rules, lockout, sign-out, removal) and `ops/hosted/admin-check.mjs` (the same properties over real TLS against the real Control Centre, run by `validate-hosted.sh`).
