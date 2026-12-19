# Hosted beta: which provider, and what it honestly costs

> **Correction (19 December 2026).** The first version of this page recommended the Hetzner Cloud **CX23**. Hetzner's own site now marks the cost-optimised plans (CX/CAX) **unavailable**, and third-party trackers report the same since mid-2026, with a "limited availability" notice on Hetzner's status page. **That recommendation is withdrawn.** The nearest orderable Hetzner plan is the AMD **CPX22**, at roughly four times the CX23 price. The comparison below is rebuilt around plans that can actually be ordered, with the *full* monthly cost and what each provider asks for at sign-up. Nothing was purchased; no account was opened.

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
| ~~Hetzner Cloud CX23 / CX33 / CAX (cost-optimised)~~ | n/a | n/a | Marked **unavailable** on Hetzner's own site (the user's check, 19 Dec 2026) and reported unavailable by trackers since mid-2026. Existing servers keep running; new orders are not possible. Prices were raised on 15 June 2026 (CX23 €3.99 → €5.49 ex VAT/IPv4). | **Withdrawn. Do not plan on it.** If it reappears on the order page it is still the cheapest option, but only an order screen proves it. |
| **Hetzner Cloud CPX22** (AMD, 2 vCPU / 4 GB / 80 GB) | Card or PayPal (**unverified**) | Yes | **About €19.49/month** excl. VAT and IPv4 (≈ €19.99 with IPv4; it was €7.99 before 15 June 2026). Reported as the closest currently sold replacement; availability varies by location and must be seen on the order page. EU locations only (Germany/Finland), no London. | Orderable *if* it shows as available; about 4× the old plan. Not the cheapest any more. |
| **Vultr Cloud Compute** (2 vCPU / 4 GB / 80 GB) | Card required; PayPal reported as a way to top up, not instead of a card (a 2023 user report, **unverified**) | Yes | **About $20/month** (≈ $0.03 an hour, billed hourly; sources agree on $20). London, Frankfurt, Amsterdam and many other regions. | **Cheapest well-known orderable plan in this class.** Shared vCPU: test. |
| **DigitalOcean Droplet** (2 vCPU / 4 GB / 80 GB, Basic) | Card, or PayPal (a DigitalOcean community answer says PayPal is accepted when you have no card; undated, **unverified**) | Yes | **$24/month** (≈ $0.036 an hour, billed per second/hour with a monthly cap); London and Frankfurt regions. Includes 4 TB transfer. | The easiest sign-up and the likeliest to work without a card. |
| **Akamai / Linode** (Shared 4 GB, 2 vCPU) | Card; PayPal has been supported historically (unverified) | Yes | **$24/month** in most regions (one tracker says $20 in some; sources conflict). London and Frankfurt. | Same class as DigitalOcean. |
| **Amazon Lightsail** (2 vCPU / 4 GB) | Card | Yes | **About $24/month** with IPv4 (unverified); London region. CPU is burstable on some plans: check the plan before trusting it with a 60 Hz loop. | Fine, not cheaper. |
| **Contabo Cloud VPS 10** (4 vCPU / 8 GB / 75 GB NVMe) | Card, PayPal and others are commonly accepted (unverified here) | Yes | **€3.60–5.50/month** depending on the billing term (the lowest figure needs a 12-month commitment; shorter terms cost more; a setup fee may apply). EU and a few other locations. | By far the cheapest on paper; **heavily shared CPU, known noisy neighbours**, so it is the one most likely to fail the 60 Hz tick. Worth a test only because it is cheap; do not commit to 12 months before a real session. |
| **OVHcloud VPS** (smallest plans) | Card / PayPal / bank (unverified) | Yes | Entry plans quoted around $4–6/month, but the specs behind those numbers could not be matched to this workload from the sources found. | Not assessed. |

Lagos↔London is about 104 ms (published inter-city pings, not phone measurements; `docs/ops/HOSTING_COSTS.md`), Frankfurt about 125 ms (unverified). Two of the Hetzner locations are in Germany/Finland; the extra ~20 ms is small next to the measured 261 ms input-to-visible at 150 ms emulated latency, but only a phone test decides (`ops/latency/index.html` in the repo does it for free).

## The recommendation (corrected)

1. **Free and always-on still does not exist for this workload without a card.** A "free" host that sleeps (Render, Koyeb, Hugging Face, Neon) is only a scratch demo for the page or platform, never for the match server.
2. **Cheapest orderable, with a card: a Vultr 2 vCPU / 4 GB Cloud Compute server at about $20/month** (about 3 cents an hour). **If you want to avoid putting a card on file, DigitalOcean's 2 vCPU / 4 GB Droplet at $24/month** is the one a community answer says accepts PayPal. **Hetzner CPX22 (about €20)** is a fine third choice *only* if the order page shows it as available. Contabo is the long shot: far cheaper, but the CPU may not hold the tick.
3. **You do not need a month.** Every option above bills hourly: a test weekend on a $20-24 server is **well under $2**, and "destroy server" in the provider's console stops the charge. The monthly figure matters only if you leave it running. Plan for ~$20-25 a month plus a domain (≈ $10-15 a year) if you keep it on.
4. **Free with a card verification (not a purchase): Oracle Always Free ARM**, if capacity exists in your region. Expect retries and possible reclaim of idle instances.
5. **No card at all:** run the tests from the MacBook with the existing tunnel procedure (`docs/ops/BETA_TUNNEL_TESTING.md`) until a card or PayPal is acceptable.
6. **Every one of these is shared vCPU.** Judge the first real session by the Control Centre's timing verdict; if ticks run late, set `RUMBLE_MAX_PLAYING_ROOMS=1` and `RUMBLE_QUICK_MAX_PLAYING=1` or move to a dedicated-CPU plan of the same provider. Nothing in the code changes: the same `wahala-hosted.sh` runs on any Linux box.

### Full monthly cost, side by side (a server kept on for a month; **all figures unverified, from search summaries**)

| Provider / plan | Server | Notes that change the bill | Domain | About, per month |
| --- | --- | --- | --- | --- |
| Vultr 2 vCPU / 4 GB | $20 | public IPv4 is included in the price; backups (optional) +20 % | ≈ $1 | **≈ $21** |
| DigitalOcean 2 vCPU / 4 GB | $24 | 4 TB transfer included | ≈ $1 | **≈ $25** |
| Linode 2 vCPU / 4 GB | $20-24 | 4 TB transfer | ≈ $1 | **≈ $21-25** |
| Hetzner CPX22 | ≈ €19.49 + IPv4 ≈ €0.50 + VAT where it applies (≈ €20-24) | VAT depends on where you are billed | ≈ €1 | **≈ €21-25** |
| Lightsail 2 vCPU / 4 GB | ≈ $24 | | ≈ $1 | **≈ $25** |
| Contabo Cloud VPS 10 | €3.60-5.50 | 12-month term for the low price; setup fee possible | ≈ €1 | **≈ €5-7** |

Lagos↔London is about 104 ms and Frankfurt about 125 ms (published inter-city pings, not phone measurements). The phone test in `ops/latency/index.html` decides, for free.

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
