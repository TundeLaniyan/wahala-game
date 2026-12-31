# WAHALA! deployment handover

Written 31 December 2026 for the Deployment conversation. It is self-contained: you do not need the development history.
Repository: `TundeLaniyan/wahala-game` (public).

## 0. Start here

| Item | Value |
| --- | --- |
| Release candidate branch | `claude/modest-gates-2s0rqu` |
| Verified code commit | `bea586fc3ed6c7d509fa9c8740e577268a91865d`. Later commits change only documentation (`docs/`, `CLAUDE.md`) |
| Pull request | [#4](https://github.com/TundeLaniyan/wahala-game/pull/4): draft, open, **not merged** |
| Publishing branch | `claude/wahala-stitch-uiux-v1` at `10d0b263` (an ancestor of the candidate, so the merge adds no other change) |
| Live site | https://tundelaniyan.github.io/wahala-game/ = `gh-pages` `2bf40289`, built from `3a8eb468`: **the release candidate, published 31 December 2026** by hand. The previous site is `c3d5e3e3` |
| Hosted multiplayer | code complete and rehearsed; **not deployed anywhere** |

Check that the code is still the verified code (this must print nothing):

```bash
git diff --stat bea586fc origin/claude/modest-gates-2s0rqu -- . ':!docs' ':!CLAUDE.md' ':!README.md'
```

If it prints anything, the evidence in section 6 does not cover it: verify again before deploying.

**Approvals:** the public offline release was approved and published on 31 December 2026 without merging PR #4, so do not push to the
publishing branch without `[skip ci]`: its CI would put the older game back. Spending money on hosting is **not** approved yet.

## 1. GitHub Actions: policy and triggers

**Binding policy (founder):** Actions budgets stay at $0 with usage blocking. No paid hosted CI, no budget increase, no
further hosted test runs. Do not dispatch or re-run workflows. Never change billing settings. Verify locally or in a cloud
container. GitHub stays the place for source and pull requests.

### What starts a workflow by itself

| Workflow | Starts on | Note |
| --- | --- | --- |
| `.github/workflows/ci.yml` (full suite, 16 browser shards, about 30-45 minutes) | **every push** to every branch except `main` and `gh-pages` (creating a branch counts); PR opened, updated or reopened; manual dispatch | each branch carries its own copy, so old branches trigger too |
| `.github/workflows/deploy.yml` | only when `ci.yml` calls it, after its gate, outside pull requests | no trigger of its own |
| `pages-build-deployment` (GitHub's own) | every push to `gh-pages` | publishes the site; a small job, needed for any publish |

There are no scheduled or chained workflows on any branch. Tag pushes, merely closing, editing or marking a PR ready, and
deleting a branch start nothing.

### How to push safely (no settings change needed)

Put `[skip ci]` in the message of the newest commit you push. GitHub then starts neither the `push` nor the `pull_request`
run. After any push, check that no new run appeared:

```bash
gh api "repos/TundeLaniyan/wahala-game/actions/runs?per_page=3" -q '.workflow_runs[]|[.name,.event,.head_sha[0:8],.status]|@tsv'
```

Do **not** put `[skip ci]` in a `gh-pages` commit: that commit has to be published.

### The consequence for releasing

The normal release path is: merge, full CI, then `deploy.yml` publishes the tested build. **Under this policy that path
cannot run**, because a merge without `[skip ci]` starts the full suite. So there are two choices:

- **A. Manual publish of a locally built and locally checked build (follows the policy, recommended).** Section 2. It
  departs, for this release, from the project rule that only `deploy.yml` publishes (`CLAUDE.md`), so say so to the
  founder when you ask for release approval. No workflow file or setting changes.
- **B. One hosted CI run on the merge (the normal path).** Contradicts the policy unless the founder makes an exception.
  GitHub documents standard hosted runners as free for public repositories, which fits the $50.64 gross / $0 billed seen
  before; that is not a reason to override the policy.

If the repository is ever made private, both Actions minutes and Pages change: with a $0 budget, CI would be blocked and
Pages may need a paid plan. Check before changing visibility.

## 2. Offline public game

A static site: no server, no accounts, no online code. Campaign, Junction Blast, City Rumble, team modes, tutorials and
loadouts all run in the browser. Saves live in the browser (`localStorage`); new fields are optional, so old saves load
and a rollback keeps them.

### Build and check (Node 22)

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run check:static        # builds dist/ and proves it has no online code or private address
```

Output: `dist/`, about 71 MB and 241 files (44-46 MB of it audio). The base path is `/wahala-game/`.

Optional browser smoke test of that exact `dist/`:

```bash
npx vite preview --port 4391 --strictPort &
WAHALA_E2E_PORT=4391 npx playwright test e2e/online-public-offline.spec.ts e2e/six-screen-ui.spec.ts e2e/audio-release.spec.ts e2e/offline-cache.spec.ts --trace off
```

(Set `WAHALA_CHROMIUM=/opt/pw-browsers/chromium WAHALA_MULTIPROCESS=1` in a Claude cloud container. The full suite is 732
tests and takes hours on one machine; run it only if the code changed.)

### Release (only after the founder approves)

1. Mark PR #4 ready. In a Claude cloud session: `gh api -X POST repos/TundeLaniyan/wahala-game/pulls/4/ccr/ready_for_review`.
   Otherwise use the button on GitHub.
2. Merge with CI skipped:

```bash
gh api -X PUT repos/TundeLaniyan/wahala-game/pulls/4/merge -f merge_method=merge -f commit_title="Release candidate, PR 4 [skip ci]" -f sha="$(git rev-parse origin/claude/modest-gates-2s0rqu)"
```

3. Build from the merge commit and prove it matches the verified code (the `git diff` must print nothing):

```bash
git fetch origin && git checkout --detach origin/claude/wahala-stitch-uiux-v1
git diff --stat bea586fc HEAD -- . ':!docs' ':!CLAUDE.md' ':!README.md'
npm ci && npm run check:static && npx vitest run tests/audio/releaseGate.test.ts
```

4. Stamp it the way `deploy.yml` does, and keep a tag of the live site for rollback:

```bash
REL=$(git rev-parse HEAD)
cp dist/index.html dist/404.html && touch dist/.nojekyll
printf '{"commit":"%s","branch":"claude/wahala-stitch-uiux-v1","run":"manual","built":"%s"}\n' "$REL" "$(date -u +%FT%TZ)" > dist/build.json
git fetch origin gh-pages
git tag pages-before-rc origin/gh-pages && git push origin pages-before-rc
```

5. Publish as one new commit on `gh-pages` (never force-push):

```bash
git worktree add --detach ../pages origin/gh-pages
find ../pages -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a dist/. ../pages/
git -C ../pages add -A
git -C ../pages commit -qm "Preview build of $REL (manual publish)"
git -C ../pages push origin HEAD:gh-pages
```

6. Verify after a few minutes: `curl -s https://tundelaniyan.github.io/wahala-game/build.json` shows `$REL`. Then on a
   phone: the menu opens, Quick Start plays, music sounds, Settings > Audio shows the AI credits, an existing save is
   still there. The offline cache may show the old page once; reload.

### Rollback

Published 31 December 2026 (founder approval): `gh-pages` `2bf40289`, built from `3a8eb468`, without merging PR #4. The
previous site is its parent commit, `c3d5e3e372b78903c541902b9cbe150e57022b3d`. The tag `pages-before-rc` is **not on
GitHub** (the cloud session's proxy refused the tag push with a 403), so the commands use the commit itself.

```bash
git fetch origin gh-pages
test -d ../pages || git worktree add --detach ../pages origin/gh-pages
git -C ../pages checkout --detach origin/gh-pages
git -C ../pages rm -rqf . && git -C ../pages checkout c3d5e3e372b78903c541902b9cbe150e57022b3d -- .
git -C ../pages commit -qm "Roll back to the previous site" && git -C ../pages push origin HEAD:gh-pages
```

If PR #4 has been merged by then, also revert the merge on the publishing branch
(`git revert -m 1 <merge commit>`), add `[skip ci]` to the revert message and push. Rolling back also brings back the old
soundtrack. To remove one song or all the originals after a rights complaint, rebuild with
`WAHALA_AUDIO_EXCLUDE` (`docs/AUDIO_CLEARANCE.md`, section 7) and publish again.

**Do not push old branches.** Their workflow copies can publish an old game over the site (`docs/CI.md`, "Single
publisher").

## 3. Hosted multiplayer beta

One Linux machine with Docker: nginx edge (HTTPS/WSS), authoritative match server, player platform, PostgreSQL, monitor,
nightly backup, and a founder-only Control Centre. Full runbook: `docs/ops/HOSTED_BETA.md`. It never touches GitHub Pages;
the beta page is a separate build served by the same machine.

### External things needed

| From the founder | Why |
| --- | --- |
| A server: 2 vCPU, 4 GB, 40 GB, public IPv4 (recommended: DigitalOcean London, Basic Regular, 2 vCPU / 4 GB / 80 GB, $24 a month plus tax, read on its own price page on 31 December 2026; other prices in `docs/ops/HOSTED_PROVIDERS.md` are unverified) | runs everything |
| A domain or hostname with an **A record** to the server | certificate and address |
| SSH access to the server | set-up and the Control Centre |
| An email address for Let's Encrypt | certificate notices |
| A password manager and an authenticator app | phone admin sign-in (optional) |
| Real testers with phones (2 to 32) | the capacity tests |

Not needed: Google or Apple developer credentials (sign-in stays off), any payment processor.

**Access from a Claude session:** a cloud session reaches only allow-listed hosts through an HTTPS proxy, so expect that
it cannot SSH to the server or open the new domain. Either connect the founder's computer to the session (Remote Control)
and work from it, or run Claude Code on the server itself. Settle this before renting.

### DNS and firewall

- DNS: `beta.<domain>` A record to the server's IPv4. Add no AAAA record unless IPv6 really works on the server.
- Inbound: 22 (key only), 80, 443, and 8444 **only** if the phone admin entry is enabled.
- Never open: 18077 (Control Centre), 18090 (control bridge); both listen on loopback only. Database, platform and match
  server publish no port.
- Outbound: package registries, Docker image registry, Let's Encrypt.

### First deployment (on the server, as a user in the `docker` group, Docker Compose 2.24+, Node 22)

```bash
git clone https://github.com/TundeLaniyan/wahala-game.git && cd wahala-game
git checkout claude/modest-gates-2s0rqu
ops/hosted/wahala-hosted.sh doctor
ops/hosted/wahala-hosted.sh init --domain beta.example.com
ops/hosted/wahala-hosted.sh build-web
ops/hosted/wahala-hosted.sh up
ops/hosted/wahala-hosted.sh cert --domain beta.example.com --email you@example.com
ops/hosted/wahala-hosted.sh check
ops/hosted/wahala-hosted.sh leaks
ops/hosted/wahala-hosted.sh access link
ops/hosted/wahala-hosted.sh link new
```

### Settings and secret names

Settings are in `ops/hosted/state/beta.env` (written by `init`; documented in `ops/env/hosted.env.example`):
`GAME_ORIGINS`, `PUBLIC_WEB_URL`, `INVITE_ONLY`, `PLATFORM_GUEST_ONLY`, `PLATFORM_TICKET_SCOPE`,
`PLATFORM_GUEST_HOURLY_CAP`, `PLATFORM_CAREER_ENABLED`, `RUMBLE_QUICK_*`, `RUMBLE_TEAM_LOCKOUT`,
`RUMBLE_MAX_PLAYING_ROOMS`, `RUMBLE_CPU_BUDGET`, `BACKUP_HOUR_UTC`, `BACKUP_KEEP_DAYS`, `SAMPLE_SECONDS`,
`SAMPLES_KEEP_DAYS`, `BETA_ALERT_WEBHOOK` (optional).

Secrets are generated on the server as files in `ops/hosted/state/secrets/` (never in Git, chat or environment
variables): `db_password`, `database_url`, `match_server_secret`, `handoff_private_key`, `admin_token`,
`platform_metrics_token`, `rumble_metrics_token`, `rumble_control_token`, `panel_token`, `invite_codes`,
`harness_invite`, and `admins.json` if the phone entry is used.

**After `init`, copy `ops/hosted/state/secrets/` once to a private place off the server.**

### Database: migrations, backup, restore

- Migrations (`player-platform/migrations/`) run automatically before the platform starts; a failed one stops it.
- Nightly `pg_dump` at 03:00 UTC to `state/backups/`, 14 days. Also: `backup`, `backups`, `restore-test`,
  `restore FILE --yes` (takes a safety backup first).
- Copy backups off the server: `ops/hosted/pull-backups.sh` (or `rsync`). Accounts and history since the last copy are
  lost if the machine is lost.

### Updating and rolling back the server

```bash
git pull
ops/hosted/wahala-hosted.sh build-web
ops/hosted/wahala-hosted.sh update       # backup, build, migrate, start, check; rolls images back if unhealthy
ops/hosted/wahala-hosted.sh rollback     # by hand, if needed
```

If the failed update added a migration, the old version refuses to start until you also `restore` the backup taken before
it. Then `build-web` from the old commit. A restart ends running matches: never update during a test.

### Admin access and recovery

- **SSH tunnel (always works):** on the server `ops/hosted/wahala-hosted.sh panel` (or install
  `ops/hosted/systemd/wahala-control-centre.service`); on your computer
  `ssh -N -L 18077:127.0.0.1:18077 user@beta.example.com`; open `http://127.0.0.1:18077/?k=<contents of panel_token>`.
- **Phone (off by default):** `admin-web enable`, `admin-web add NAME` (password and authenticator key shown once), open
  port 8444, restart the panel, open `https://beta.example.com:8444/`. Needs the real certificate.
- **Lost phone or password:** `admin-web reset NAME` or `remove NAME` over SSH. **Lost SSH:** use the provider's console.
- **Suspected leak:** `rotate admin-token|platform-metrics-token|rumble-metrics-token|match-server-secret|db-password|ticket-key`,
  `link revoke CODE`, `access invite`.
- **Turn features off:** `career off`, `quick off`, `rooms off`, `lockout baseline`.

## 4. The five human tests (2 / 4 / 8 / 16 / 32)

| Button in the Control Centre | Humans (founder included) | Bots |
| --- | ---: | ---: |
| 2-Player Test (Connectivity) | 2 | 30 |
| 4-Player Test (Gameplay) | 4 | 28 |
| 8-Player Test (Network Stability) | 8 | 24 |
| 16-Player Test (Performance) | 16 | 16 |
| 32-Player Test (Full Capacity) | 32 | 0 |

For each, in order, moving up only after a PASS:

1. `access link`, `link new`; send that link to the testers. Keep `career off`.
2. Open the panel, press the size button, open the test room.
3. Testers open the link, type a nickname, press **Join the test session**, then Ready.
4. When all N of N are ready, press Start. "Start with fewer humans" records the test as INCOMPLETE.
5. After the match press Return to lobby (the report becomes final). Download it, or run
   `ops/hosted/wahala-hosted.sh report` and copy the archive with `scp`.

**Verdicts:** PASS (all humans connected, match completed, no limit crossed), WARNING, FAIL, INCOMPLETE. Only a PASS with
real people counts; simulated runs are labelled SIMULATED and prove only the plumbing. Limits are in
`ops/beta/test-thresholds.json`. **Monitoring:** the panel's live view, `status`, `logs [service]`, one sample a minute in
`state/samples/`. If ticks run late, set `RUMBLE_MAX_PLAYING_ROOMS=1` and `RUMBLE_QUICK_MAX_PLAYING=1`, or take a
dedicated-CPU plan.

## 5. Current status of each test size

All five presets are implemented. **No size has been passed by real humans: 2, 4, 8, 16 and 32 are NOT TESTED.**

## 6. Evidence

All on code `bea586fc`. "Local" means a Claude cloud container (4 CPUs, 16 GB) on 31 December 2026.

| Check | Where | Result |
| --- | --- | --- |
| Type check (game, match server, platform) and lint | local | clean |
| Unit tests | local | 6,047 passed, 11 skipped, 0 failed (CI: all 6,058 ran, 0 failed) |
| Match server tests | local | 399 passed |
| Player platform tests | local | 310 passed |
| Public build check (`check:static`) | local | passed: no online code, no private address, no Pixabay file |
| Full browser suite, 16 shards | CI run 52995018491 | 732 listed, 0 failed, 229 skipped by design, 1 passed on retry |
| Two-browser online test | CI run 52995018491 | passed |
| Browser smoke test of the locally built offline `dist/` | local | 45 passed, 21 skipped, 0 failed |
| Campaign chain, 21 missions, Normal, one seed, scripted player | local | 21 of 21 |
| Hosted rehearsal (`ops/hosted/validate-hosted.sh`): real images, TLS, real browser | local | 49 of 49 |
| Backend validation (`ops/beta/validate.sh`): security, outage, backup, restore | local | 259 of 259 |
| Test Centre acceptance, all five presets with SIMULATED clients | local | 87 of 87 |
| Manual publish and rollback commands (nothing pushed) | local | publish tree 244 files; rollback identical to the live tree |
| `npm audit`, production dependencies | local | game 0, platform 0, match server 7 (4 low, 3 moderate) |

The simulated runs' timing verdicts (WARNING at 2, 4 and 8, PASS at 16 and 32, in the Test Centre suite; FAIL in the
hosted rehearsal) belong to a shared container. They say nothing about a rented server or real players.

## 7. Still outstanding (needs the real world)

- A rented server's speed, a real domain and Let's Encrypt certificate.
- Physical phones and Nigerian mobile networks (`ops/latency/index.html` measures latency).
- All five human test sizes; real players' judgement of the team modes and the campaign.
- A real authenticator app on the phone admin entry; a restore on a second machine; the nightly backup firing.
- Listening to the new arena music on a phone (`docs/AUDIO_PHONE_ACCEPTANCE.md`).

## 8. Known limitations (none is an open build or test failure)

- A new arena's first frame can freeze for a few seconds on slow graphics hardware.
- Ebute Metta's boss on Hard beats a human-like script in about half its attempts.
- Three story lines (the Landlord and Bayo) are provisional until the founder approves them.
- Founder tools are reachable on the public game by anyone who knows the address: `?testlab=1` (temporary,
  `docs/TEST_LAB.md`, nothing is saved) and `?debug`. Both are on the live site today. Removing the Test Lab after the
  founder's phone checks is written up in that file.
- Audio rights rest on the founder's authorisation, not on a licence: no similarity check of the eight songs, voice model
  not recorded (`docs/AUDIO_CLEARANCE.md`). The former Pixabay files remain visible in the public repository
  (`tools/audio/archive/pixabay/`) and its history.
- Hosted: two matches play at once; a restart ends running matches; one machine; no DDoS protection or content security
  policy; `npm audit` lists advisories in the match server's dependency tree (`docs/ops/DEPENDENCY_SECURITY.md` explains
  why they are not shipped).
- Shop has a catalogue but no prices or payments. Keep it that way.
- `offline-cache.spec.ts` sometimes passes only on retry (it looks at a cache just before it is cleared).

## 9. Prompt for the Deployment conversation

```text
You are the deployment conversation for WAHALA! (GitHub repository TundeLaniyan/wahala-game).
Read docs/DEPLOYMENT_HANDOVER.md on branch claude/modest-gates-2s0rqu first and follow it. It is the single source of truth; you do not need earlier history.

Binding rules:
- GitHub Actions budget stays at $0. Do not start, dispatch or re-run any workflow. Every push to a source branch and every merge must carry [skip ci]; check afterwards that no run started. Never change billing settings.
- Do not add features or change design, balance or audio. Fix only a defect that blocks deployment, and verify it locally or in your container.
- Ask me before: publishing to the public site, spending any money, or creating any external account. Never ask me to paste a secret or password into the chat.

Work in this order:
1. Confirm the code still matches the verified commit (section 0) and report anything that differs.
2. Offline public release: build and check it locally, then show me the result and ask for my approval. Only after I approve, follow section 2 (manual publish with a rollback tag) and verify the live build.json.
3. Hosted beta: first tell me the shortest list of things you need from me (server, domain, access to the server from this conversation, email) with one recommended option and its current price checked on the provider's own page. After I provide them, deploy by section 3, run check and leaks, take a backup, copy secrets and backups off the server, and run restore-test.
4. Take me through the 2, 4, 8, 16 and 32 human tests one at a time (section 4). Never call a size passed without a real-human PASS report.

Keep my manual work to a minimum, tell me exactly where to click or what to type when I must act, and report plainly what was and was not verified.
```
