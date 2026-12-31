# WAHALA! hosted beta: the runbook

Branch `claude/wahala-hosted-beta-foundation-v1`. This turns the validated private-beta stack (`docs/ops/BETA_HANDBOOK.md`) into something you can rent a machine for and leave running, so testers connect **without your MacBook being on**. It is a thin layer (`ops/hosted/`) on top of the existing stack: the match simulation, the player platform and the Control Centre are the same code. **Nothing here is deployed, bought or published; the original GitHub Pages game is untouched.**

Read first: what is proven and what is not is in [section 9](#9-what-was-verified-here-and-what-was-not). Which machine to rent and what it costs is in [HOSTED_PROVIDERS.md](HOSTED_PROVIDERS.md). How guests enter is in [HOSTED_GUEST_ACCESS.md](HOSTED_GUEST_ACCESS.md), monitoring in [HOSTED_MONITORING.md](HOSTED_MONITORING.md), security in [HOSTED_SECURITY.md](HOSTED_SECURITY.md).

## 1. The picture

```
 phone / browser ──https/wss──▶  edge (nginx, ports 80 + 443, the only public door)
                                   ├─ /                the beta page (static files, dist-beta/)       same address as the game server,
                                   ├─ /v1 /.well-known  player platform  ──▶ PostgreSQL (named volume)  so no cross-site cookies / CORS
                                   └─ websocket upgrade authoritative match server (60 Hz, 32 fighters)
 never routed:  /control /admin /internal /metrics /ready /debug   (404 from outside)

 your laptop ──ssh -L──▶  Control Centre (a Node process on the server, 127.0.0.1 only) ──▶ control-bridge (127.0.0.1 only) ──▶ match server control plane (bearer token)
```

| Piece | Where | Persistent? |
| --- | --- | --- |
| PostgreSQL 16 | container `db`, internal network only | volume `…_wahala-db`; nightly `pg_dump` (14 days) to `state/backups/` |
| Player platform (guests, tickets, parties, results) | container `platform`, internal | stateless; state is in PostgreSQL |
| Match server (rooms, bots, reconnection) | container `rumble`, internal | in-memory by design; a restart ends a running match (see 7) |
| Edge | container `edge` | certificates in `state/certs` |
| Monitor | container `monitor` | one sample a minute to `state/samples/*.ndjson` (30 days) |
| Control Centre | **host process** (not a container), `127.0.0.1:18077` | reports in `state/tests/` |

Secrets are files in `ops/hosted/state/secrets/` (0644 inside a 0700 folder so the unprivileged container users can read them; the folder is the protection). Nothing secret is in environment variables, images, the page or logs (verified, see 9).

## 2. What you need (the decisions only you can make)

1. **A machine**: Linux with Docker, **2 vCPU / 4 GB RAM / 40 GB disk**, a public IPv4, ports 80 and 443 open. **Plan on about $20–25 a month if you leave it on** (a few cents an hour if you delete it after a test). The Hetzner CX23 once recommended here is **no longer orderable**; the corrected, orderable comparison (Vultr, DigitalOcean, Linode, Hetzner CPX22, Lightsail, Contabo) with full costs and payment requirements is in [HOSTED_PROVIDERS.md](HOSTED_PROVIDERS.md). A machine that "sleeps" cannot run this: see that document.
2. **A domain name** you control (any registrar; about $10 a year) and one **A record** `beta.yourdomain.com → the machine's IP`. A free hostname that points at an IP (for example a DDNS name) also works for the certificate.
3. **Authorisation to spend** on 1 and 2. This branch buys nothing.

## 3. First start (about 30 minutes, once)

On the machine, as a normal user in the `docker` group:

```bash
git clone https://github.com/TundeLaniyan/wahala-game.git && cd wahala-game
git checkout claude/wahala-hosted-beta-foundation-v1
ops/hosted/wahala-hosted.sh doctor                         # docker, compose >= 2.24, memory, cpu, disk, clock, ports
ops/hosted/wahala-hosted.sh init --domain beta.yourdomain.com
ops/hosted/wahala-hosted.sh build-web                      # the beta page, built inside Docker (5-10 min)
ops/hosted/wahala-hosted.sh up                             # builds the two images the first time (3-6 min), starts everything
ops/hosted/wahala-hosted.sh cert --domain beta.yourdomain.com --email you@yourdomain.com   # real certificate (the DNS record must already point here)
ops/hosted/wahala-hosted.sh check                          # from outside: page, headers, hidden admin paths, CORS, redirect
ops/hosted/wahala-hosted.sh access link                    # who may enter (see HOSTED_GUEST_ACCESS.md)
ops/hosted/wahala-hosted.sh link new                       # prints the join link to send to ONE group
```

`init` also creates the Ed25519 ticket key, the invite file, the Control Centre's own simulated-client code and the control-plane token. Back up `ops/hosted/state/` (it holds every secret) somewhere that is not this machine (section 6).

### Alternative: the page on a separate static host

The default serves the page from the same address (simplest, no CORS). To use a separate host instead, build the page for that origin, upload `dist-beta/` there, and set `GAME_ORIGINS` in `state/beta.env` to that origin (the platform and the match server only accept browsers from `GAME_ORIGINS`). Do **not** use the public GitHub Pages site for this: the beta page is built with beta endpoints and a beta guard that refuses to build for the public site.

## 4. Running a test (the Control Centre)

On the server: `ops/hosted/wahala-hosted.sh panel` (keep it running, or use `tmux`/`systemd`: `ops/hosted/systemd/wahala-control-centre.service`). On **your computer**:

```bash
ssh -N -L 18077:127.0.0.1:18077 you@beta.yourdomain.com
```

then open the private link the panel prints (`http://127.0.0.1:18077/?k=<token from state/secrets/panel_token>`). The panel is **not** reachable from the internet, has its own token, rejects foreign Hosts/origins, and is the only place that can open rooms, start matches, kick, or read the control plane. Choose a preset (2 / 4 / 8 / 16 / 32 humans), open the test room, send testers the join link, start when they are ready, read the PASS / WARNING / FAIL report afterwards (also downloadable from the server: `wahala-hosted.sh report`).

**Two ways in, same panel.** From a laptop: the SSH tunnel above (always available, the fallback). From a phone, with no laptop: `wahala-hosted.sh admin-web enable`, then `admin-web add NAME`, and open `https://beta.yourdomain.com:8444/`: a generated password plus an authenticator code, roles, lockouts and an audit log ([HOSTED_ADMIN_ACCESS.md](HOSTED_ADMIN_ACCESS.md)).

**Players do not wait for you.** Guests can press **Quick Match** at any time: the server keeps a casual lobby open (capped, rate limited, Career XP only if you switch it on, paused while your organised test is open): [HOSTED_QUICK_MATCH.md](HOSTED_QUICK_MATCH.md).

Simulated-client runs (headless clients inside the server's own Docker network) are available in the panel and are labelled **SIMULATED** everywhere: they test the plumbing, never human acceptance.

## 5. Daily operation

| Task | Command |
| --- | --- |
| status / logs | `wahala-hosted.sh status`, `logs [service]` |
| stop / start (keeps players' data) | `down`, `up` |
| who may enter | `access open` \| `access link` \| `access invite`; `link new|list|revoke CODE` |
| prove nothing admin is public | `check` |
| prove no secret leaked | `leaks` |
| one downloadable record of monitoring + reports | `report` then `scp user@server:…/hosted-report-….tar.gz .` |
| update to a new commit | `git pull`, `build-web`, `update` (rebuilds images, migrates, keeps the previous images for `rollback`) |
| certificate renewal | `cert-renew` (put it in cron weekly) |

## 6. Database: migrations, persistence, backup

- **Migrations** run in the one-shot `migrate` service before the platform starts, are numbered SQL files (`player-platform/migrations/`), and record themselves in `schema_migrations`. A new release's migration runs automatically on `update`; the platform will not start on a failed migration. Take `backup` first (the `update` command does).
- **Persistence**: PostgreSQL stores into the Docker volume `<project>_wahala-db`. `down`/`up`, a reboot and `update` keep it. Only `destroy --yes` removes it. Verified: a guest session created before a stop is still valid after (section 9).
- **Backups**: a nightly `pg_dump` at 03:00 UTC, 14 days kept, in `state/backups/`; `backup` takes one now; `restore-test` restores the newest into a throw-away database and compares counts (passes in the verification); `restore FILE --yes` replaces the live database (after taking a safety dump).
- **An off-machine copy is YOUR job** (a backup on the same disk dies with the disk): from your own computer, daily or after tests:

  ```bash
  rsync -a --chmod=go-rwx you@beta.yourdomain.com:wahala-game/ops/hosted/state/backups/ ~/wahala-backups/
  ```

  (`ops/hosted/pull-backups.sh` wraps it.) Also copy `state/secrets/` once, privately: without `handoff_private_key` and `match_server_secret` an old backup restores but live tickets cannot be verified until you rotate.

## 7. Restarts and shutdowns

`SIGTERM` (what Docker sends on `down`, `update`, `restart`) is handled by both services: the match server flips `/ready` to 503 first (so a proxy or the founder's script can see it is draining), then closes its rooms and sockets and exits `0` within Docker's 20 s grace period; the platform stops taking requests, finishes in-flight ones and exits `0` (verified: both exit code 0). **A restart ends any running match** (the simulation is in memory by design; it does not wait for a match to finish): do not run `update`, `down` or `restart` during a test. The platform data (accounts, sessions, results already reported) is in PostgreSQL and survives. A hard kill (power loss, OOM) is the same, without the courtesy. Docker restarts every container after a crash or reboot (`restart: unless-stopped`); Docker itself must be enabled at boot (`systemctl enable docker`).

## 8. Limits to know before inviting people

- **2 matches play at once** (`RUMBLE_MAX_PLAYING_ROOMS=2`, `RUMBLE_CPU_BUDGET=70`). Measured: a bot-filled room uses about half of one core. A third room is refused with a clear message, not slowed down. Change only after measuring on the machine you actually rent.
- 32 fighters per match (humans + bots). "2/4/8/16/32 humans" are the five Control Centre presets; 32 humans means no bots. How well 32 real phones perform on a rented 2 vCPU is **not yet measured**; the first real session is that measurement.
- Bandwidth: about 21 KB/s out from the server for a 2-human room (measured, simulated); 32 real players will cost more. A month of heavy testing is a few tens of GB, far inside any VPS allowance.
- Tickets live 2 minutes and the guest system needs the server clock to be right (`doctor` checks NTP).

## 9. What was verified here, and what was not

Verified in a real Docker run of this exact branch (`ops/hosted/validate-hosted.sh`, throw-away stack, self-signed certificate on a rehearsal hostname, results in the final report and `docs/ops/HOSTED_VALIDATION.md`):
the images build and run as an unprivileged user; only the edge and the loopback bridge publish ports; the page and headers; the admin/control/metrics paths are 404 from outside; the match server's control plane refuses without its token; guest joining in all three admission modes; ticket-scope enforcement; WSS join with and without a ticket; a forced network cut and a re-join; a Control-Centre-driven **simulated** run with a forced drop and 100 % reconnection; persistence across stop/start; backup and restore; graceful stop (exit 0); no secret value in the page, logs, saved reports or container configuration; the monitoring sample file.

**Not verified** (cannot be from here): a real domain and a Let's Encrypt certificate; a rented server's speed; real phones on Nigerian networks; any number of real humans. **Synthetic load is not human capacity.** The timing verdict of the simulated run belongs to the sandbox that ran it (nested Docker on shared CPUs), not to a rented server.
