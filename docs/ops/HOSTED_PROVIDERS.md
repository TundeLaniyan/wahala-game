# Hosted beta: which provider, and what it honestly costs

**Read this first.** This session's network allows package registries and a few code hosts, not provider pricing pages. **No figure below was read from the provider's own page**: each comes from search-result summaries (and, for CPU/RAM of free tiers, from memory), and some sources conflict (noted). Free-tier terms change monthly. **Re-check every number on the provider's page before you sign up for anything.** Nothing was purchased, registered or deployed.

## What the workload needs (measured, not guessed)

| Need | Why | Source |
| --- | --- | --- |
| **Always on, persistent WebSockets** | a match is a long-lived socket; a cold start of 30–60 s in front of a tester is a failed test | design |
| **≥ 1 full, steady core for the match server** | 60 Hz authoritative tick for 32 fighters; a bot-filled room uses about **50 % of a core** and ~173 MB RSS with 2 humans + 30 bots; the capacity cap is 2 playing rooms at 70 % CPU budget | `docs/ops/BETA_LOAD_RESULTS.md`; this branch's rehearsal |
| ~4 GB RAM total | match server ≤ 1 GB, platform 384 MB, PostgreSQL 768 MB, edge/monitor/backup, the OS, headroom for the page build | `ops/beta/compose.yml` limits |
| Persistent PostgreSQL | accounts, sessions, results, backups | design |
| Stable URL + HTTPS/WSS | tickets, CORS and the certificate bind to one hostname | design |
| 80 and 443 reachable; a root-capable shell | the certificate tool needs port 80; Docker | handbook |

**CPU is the constraint that decides.** A tick that is late is a visible stutter for everybody: a CPU that is shared, throttled or "0.1 vCPU" cannot hold 60 Hz for 32 fighters however much RAM it has.

## The candidates, honestly

| Option | Card? | Always on? | Fit | Verdict |
| --- | --- | --- | --- | --- |
| **Render, free web service** | No | **No: spins down after ~15 min idle**, ~1 min cold start (an open WebSocket keeps it awake, an idle lobby does not). 750 free instance-hours a month. | Free instances are a fraction of a core (about 0.1 CPU / 512 MB; **unverified**): cannot hold the tick. No persistent disk. Free Postgres: 1 GB, **expires after 30 days** (14-day grace), no backups. | Smoke tests of the page/platform only. **Cannot be presented as always-on, and cannot run the simulation.** |
| Render paid (Starter) | Yes | Yes | **$7/month** for 0.5 CPU / 512 MB per service (unverified); Postgres is billed separately (about $6/month at the low end, third-party figure); the match server would need a bigger instance. Realistically $25+ for the same capacity as a VPS. | Works, but poor value for this shape of workload. |
| **Fly.io** | Usually (trial limited to ~2 h / 7 days, unverified) | Yes | Smallest always-on machine (shared-cpu-1x, 256 MB) about **$2.19/month**: far too small; a 2 GB shared machine is about $10+. Shared CPUs are throttled. | Possible; not cheaper than a VPS and more moving parts. |
| **Koyeb free** | Reported no | **No**: scales to zero after ~1 h; 0.1 vCPU / 512 MB (unverified); new sign-ups were reported restricted | Too small | No. |
| **Railway** | Trial credit ($5 one-off, unverified), then Hobby from ~$5/month usage-based | Yes while credit lasts | Usage-priced; a 1-core always-on service is about $10–20/month; conflicting free-plan reports | Not cheaper than a VPS. |
| **Hugging Face Spaces (free)** | No | Sleeps after inactivity; Docker Spaces terms unclear | 2 vCPU / 16 GB nominal, but ephemeral storage, no persistent Postgres, not meant for game servers | No. |
| **Neon free Postgres** | No | Scales to zero after ~5 min idle (a wake-up delay on the first query) | ~1 GB, 100 compute-hours/month | Fine for a throw-away platform demo; not for a game whose first request must not stall. |
| **Oracle Cloud "Always Free"** | **Yes, verification card (a hold, not a charge)** | Yes, **but** idle instances can be reclaimed and capacity in popular regions is often unavailable | ARM Ampere A1: reported **cut from 4 OCPU/24 GB to 2 OCPU/12 GB in 2026** (unverified); that is more than enough for this stack | **The only genuinely free always-on host with enough CPU**, if you accept a card on file, regional capacity luck and the reclaim risk. The ARM build of the images needs one verification run (Node and Postgres images are multi-arch; not tested here). |
| **Hetzner Cloud CX23** (2 vCPU / 4 GB / 40 GB, 20 TB traffic) | Card or PayPal (unverified) | Yes | About **€5.49/month** after the 15 June 2026 rise (was €3.99), reported hard to order at times; shared vCPU, so test it; EU locations (Germany/Finland), no London | **Best price/performance, recommended.** |
| Hetzner CCX13 (2 *dedicated* vCPU / 8 GB) | same | Yes | about **€43/month** after the rise | Overkill for the beta; the tick-sensitive upgrade if the shared CX shows jitter. |
| **Amazon Lightsail** 2 vCPU / 4 GB | Card | Yes | **$24/month** (IPv4); a London region exists (unconfirmed which plans); CPU may be burstable (unconfirmed): check before trusting it with a 60 Hz loop | Familiar, closer to Lagos, 4× the price. |
| **Vultr** 2 vCPU / 4 GB | Card | Yes | about **$20/month**; London exists | Same class as Lightsail. |

Lagos↔London is about 104 ms (published inter-city pings, not phone measurements; `docs/ops/HOSTING_COSTS.md`), Frankfurt about 125 ms (unverified). Two of the Hetzner locations are in Germany/Finland; the extra ~20 ms is small next to the measured 261 ms input-to-visible at 150 ms emulated latency, but only a phone test decides (`ops/latency/index.html` in the repo does it for free).

## The recommendation

1. **Free and always-on does not exist for this workload without a card.** A "free" host that sleeps (Render, Koyeb, Hugging Face, Neon) is only acceptable as a scratch demo for the page or the platform, never for the match server, and must never be described as always-on.
2. **Cheapest viable, with a card or PayPal: one Hetzner CX23 (about €5.49/month, about €0.01 an hour if you destroy it after a test)**, running the unchanged Docker stack. Budget: server about €5.5 + domain about €10/year ≈ **€6–7 a month all-in**; a one-off test weekend on an hourly-billed server is cents.
3. **If you will not put a card anywhere**: nothing in the table runs a 60 Hz 32-fighter match well; do the tests from the MacBook with the existing Cloudflare Quick Tunnel procedure (`docs/ops/BETA_TUNNEL_TESTING.md`, unchanged on the base) until a card is acceptable.
4. **If a card verification (not a purchase) is acceptable**: try Oracle Always Free A1 first (cost $0 if it stays within the free limits). Expect to retry for capacity.
5. **Upgrade path**, only if a real session shows tick jitter: the same stack on a dedicated-vCPU plan (CCX13, ≈€43) or Lightsail/Vultr in London for latency. No code change: the same `wahala-hosted.sh` runs on any Linux box.

None of this requires you to commit to a term: hourly-billed servers can be deleted the same day (`destroy --yes`, then delete the server in the provider's console).

## Sleeping, cold starts, bandwidth, memory, connection limits (explicit)

| | Free PaaS tiers (Render/Koyeb/HF/Neon) | A VPS (Hetzner/Lightsail/Vultr/Oracle) |
| --- | --- | --- |
| **Sleeping** | Yes: 15 min–48 h idle depending on the provider | Never |
| **Cold start** | ~1 min (web service), seconds for a database wake-up; the first tester after a quiet hour waits or times out | None |
| **Bandwidth** | a few GB to 100 GB a month, sometimes "fair use" | 4–20 TB included; this game uses roughly 21 KB/s per 2-human room, ≈ 0.1 GB per player-hour at 32 fighters (estimate), so tens of GB for a big month |
| **Memory** | 256–512 MB per service: PostgreSQL + platform + match server cannot share it | 4 GB for the whole stack, as measured |
| **Connections** | WebSocket limits and idle timeouts are provider-specific and often undocumented; free tiers cut long idle sockets | none beyond the guard's own caps (`RUMBLE_MAX_*`, edge zones) |

## Capacity for 2 / 4 / 8 / 16 / 32 humans: what is known

| Humans (+ bots to 32) | What exists | What is measured |
| --- | --- | --- |
| 2, 4, 8, 16, 32 | the five Control Centre presets, reports PASS / WARNING / FAIL | server side with simulated clients on the earlier validation machine: a bot-filled room ≈ 50 % of one core, 0 dropped ticks at 2 humans; **32 real phones on a rented 2 vCPU: not measured** |
| Two matches at once | the cap | the 2-room limit was measured on a 4-vCPU machine; on a 2 vCPU rented VM set `RUMBLE_MAX_PLAYING_ROOMS=1` if the first real session shows late ticks |

The first real session on the rented machine, run from the Control Centre with real phones, is the capacity measurement. **Synthetic runs are plumbing tests and are labelled SIMULATED in every report.**
