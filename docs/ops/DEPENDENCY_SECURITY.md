# Dependency audit: what was found, what was fixed, what remains

Triggered by `npm ci` reporting **12 vulnerabilities (10 moderate, 2 critical)** in the root project. Method: `npm audit --json` in each of the three lockfiles (`/`, `server/`, `player-platform/`), then for each advisory: is the package in a **shipped artifact** (the static game page, the match-server container, the platform container) or only in development/test tooling; is it a **direct** or **transitive** dependency; is the vulnerable code path **reachable** in how this project uses it. `npm audit fix --force` was **not** used (it would have downgraded `@colyseus/ws-transport` to 0.17, a breaking change to the match server's network layer); no major-version upgrade was made.

> **Update, 31 December 2026 (release candidate).** New advisories: `ws` 8.0.0 - 8.23.3 (**high**: memory exhaustion and a crash from hostile WebSocket frames). Unlike everything below, this one **is** in the match server's container and reachable from the internet, so it was a real exposure for a hosted beta. Updated in range to 8.23.4 in `server/` and `/`; `minimatch` (dev tooling) updated too. After: root 0, `player-platform/` 0, `server/` 7 (4 low, 3 moderate), all in Colyseus's unused authentication tree described below.

## Result

| Lockfile | Before | After | Shipped to players/servers? |
| --- | --- | --- | --- |
| `/` (game client, tests, tooling) | 12 (10 moderate, **2 critical**) | **0** | the static build only; every flagged package was dev tooling |
| `player-platform/` | 0 | 0 | yes (container) |
| `server/` (match server) | 11 (2 low, 9 moderate) | 9 (6 low, 3 moderate) | yes (container) — **none of the 9 is in the shipped bundle** |

## Root: what the 12 were (all fixed with in-range updates)

| Package | Severity | Kind | Exploitable here? | Action |
| --- | --- | --- | --- | --- |
| `vite` 8.3.0–8.3.6 (GHSA-p4f5-76q4-ffq7) | **critical** | direct, **dev dependency** | Only if the Vite *dev server* is reachable by an attacker (e.g. `npm run dev:online` bound to a LAN or a tunnel). **Not** in the shipped static build, the container images or the deployed page. | Pinned `vite@~8.3.8` (patched, same rolldown line; a plain `audit fix` jumped to 8.4.x, which was reverted as an unnecessary minor change). **Still: do not expose `dev:online` to an untrusted network.** |
| `cross-spawn` 7.0.x | **critical** | transitive via eslint, dev only | Windows-only command-injection path; the code that spawns processes is the linter on a developer machine | updated to 7.1.2 |
| `minimatch`, `semver` (ReDoS) via eslint, typescript-eslint, sharp | moderate | transitive, dev/build only | local, needs an attacker-chosen pattern/version string fed to the dev tool | updated in range (eslint 10.17, typescript-eslint 8.76, semver 7.8.6, minimatch 11.x) |
| postcss and similar build-tool transitives | moderate | dev/build only | build-time only | updated in range |

Verification after the update: `npx tsc --noEmit` clean; the affected unit suites pass; the production-bundle guard tests (`tests/online/public-bundle.test.ts`, `build-guard`) pass. See `docs/ops/HOSTED_VALIDATION.md` for the full command list and results.

## Match server (`server/`): nine remaining, none shipped

All nine advisories sit in Colyseus's **optional authentication tree** (`@colyseus/auth` → `grant` → `jwk-to-pem` → `elliptic`, `request-oauth` → `uuid`) and in the `@colyseus/*` packages that merely depend on it. This project does not use Colyseus auth (identity is the platform's own signed ticket), and the production server is a single esbuild bundle (`server/dist/rumble-server.mjs`). **Bundle inspection: `elliptic`, `jwk-to-pem`, `grant`, `@colyseus/auth`, `request-oauth` and `uuid` are not in it**, so they are not in the container. They remain in `server/node_modules` (and `npm audit`) only because Colyseus lists them as dependencies.

| Advisory | Severity | In the container? | Reachable? |
| --- | --- | --- | --- |
| `elliptic` risky ECDSA implementation (no patched version exists) | low | no | no (not loaded) |
| `jwk-to-pem` (via elliptic) | low | no | no |
| `grant` (OAuth middleware), `request-oauth` | moderate | no | no |
| `uuid` < 11.1.1 missing buffer bounds check in v3/v5/v6 when a `buf` is passed | moderate | no | no |
| `@colyseus/auth`, `@colyseus/core`, `@colyseus/sdk`, `@colyseus/ws-transport` | low | the core and ws-transport yes; flagged only for depending on the above | no, the flagged path is the auth tree |

The one flagged package that **is** bundled — `semver` 7.5 (via `@pm2/io`, ReDoS, local attack vector only) — was fixed with an npm `overrides` entry (`semver ^7.8.6`) in `server/package.json`.

**Unresolved, honestly:** `npm audit` for `server/` will keep printing 9 until Colyseus ships an update that drops or bumps the auth tree; the offered "fix" is a downgrade of `@colyseus/ws-transport`, which would break the server. Re-check on each Colyseus release; the tripwire is that the bundle must not start importing those modules (`ops/hosted` does not test this; a one-line `grep` over `server/dist/rumble-server.mjs` after `npm run build` does).

## Player platform

0 advisories at the time of the audit, with `jose`, `pg` and the HTTP stack in range.

## Operational residue (not dependencies)

- Base images (`node:22-slim`, `postgres:16`, `nginx:1.28-alpine`) are pinned by tag, not digest; rebuild periodically (`update` rebuilds) to take security updates. A digest pin and an automated rebuild belong to a later hardening pass.
- The Docker daemon and the OS of the rented machine are the machine owner's to patch: enable the distribution's unattended security updates.
