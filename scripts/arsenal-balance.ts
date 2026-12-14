/**
 * Experimental generator arsenal: first balance MEASUREMENTS (docs/CAREER_ARSENAL_BALANCE.md). Headless bot matches only: they
 * show whether a configuration is playable by the game's own bots, whether one dominates, and where tight maps tilt it.
 * They do NOT prove competitive balance (bots are not people, N is small, the bots' own fuse model is only approximately
 * tuned to a non-standard generator). Deterministic: the same options give the same numbers.
 *
 *   npx tsx scripts/arsenal-balance.ts [--matches 40] [--difficulty standard] [--seed 1000] [--rumble 8] [--out file.json]
 */
import { writeFileSync } from 'node:fs';
import { ARSENAL, ARSENAL_KINDS, ARENAS, STANDARD_ARENA_IDS, Tile, createGame } from '../src/sim';
import type { ArsenalKind, Difficulty } from '../src/sim';
import { runMatch } from '../src/ai/headless';

const argv = process.argv.slice(2);
const opt = (name: string, d: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1]! : d;
};
const MATCHES = Number(opt('matches', '40'));
const DIFF = opt('difficulty', 'standard') as Difficulty;
const SEED = Number(opt('seed', '1000'));
const RUMBLE_MATCHES = Number(opt('rumble', '8'));
const OUT = opt('out', '');
/** Tuning runs: `--wide 1.5,1,1` / `--quick 0.6,-1,0` override fuseScale,rangeDelta,maxActive (0 = none) for this run only. */
for (const [flag, kind] of [
  ['wide', 'wideArea'],
  ['quick', 'quickFuse'],
] as const) {
  const v = opt(flag, '');
  if (!v) continue;
  const [f, d, m] = v.split(',').map(Number);
  Object.assign(ARSENAL[kind], { fuseScale: f, rangeDelta: d, maxActive: m ? m : null });
}
const SKIP_MIXED = argv.includes('--skip-mixed');

interface Tally {
  seats: number;
  wins: number;
  draws: number;
  suicides: number;
  placed: number;
  kills: number;
  survival: number;
  statKills: number;
  statDeaths: number;
}
const empty = (): Tally => ({
  seats: 0,
  wins: 0,
  draws: 0,
  suicides: 0,
  placed: 0,
  kills: 0,
  survival: 0,
  statKills: 0,
  statDeaths: 0,
});
const bump = (
  t: Tally,
  s: {
    alive: boolean;
    suicide: boolean;
    placed: number;
    kills: number;
    survivedSeconds: number;
    statKills: number;
    statDeaths: number;
  },
  won: boolean,
  draw: boolean,
) => {
  t.seats++;
  if (won) t.wins++;
  if (draw) t.draws++;
  if (s.suicide) t.suicides++;
  t.placed += s.placed;
  t.kills += s.kills;
  t.survival += s.survivedSeconds;
  t.statKills += s.statKills;
  t.statDeaths += s.statDeaths;
};
/** Wilson 95 % interval of a share. */
function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;

/** Share of walkable tiles with at most two open orthogonal neighbours (soft blocks count as walls: the hard layout). */
function corridorIndex(arenaId: string): number {
  const s = createGame({
    seed: 1,
    arenaId,
    players: [
      { name: 'a', characterId: 'streetBaller', isBot: true, difficulty: 'rookie' },
      { name: 'b', characterId: 'streetBaller', isBot: true, difficulty: 'rookie' },
    ],
  });
  let open = 0;
  let tight = 0;
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      if (s.tiles[y * s.width + x] === Tile.Hard) continue;
      open++;
      // soft tiles are open once blasted: count them as open for the neighbours
      const soft = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].filter(([dx, dy]) => {
        const nx = x + dx!;
        const ny = y + dy!;
        return (
          nx >= 0 && ny >= 0 && nx < s.width && ny < s.height && s.tiles[ny * s.width + nx] !== Tile.Hard
        );
      }).length;
      if (soft <= 2) tight++;
    }
  return open === 0 ? 0 : tight / open;
}

const report: Record<string, unknown> = { options: { MATCHES, DIFF, SEED, RUMBLE_MATCHES } };
const started = Date.now();

// ---- A. mixed lobbies on every standard arena: two standard seats, one quick-fuse, one wide-area, rotated each match
const mixed: Record<string, Record<ArsenalKind, Tally>> = {};
const mixedAll: Record<ArsenalKind, Tally> = { standard: empty(), quickFuse: empty(), wideArea: empty() };
for (const arenaId of SKIP_MIXED ? [] : STANDARD_ARENA_IDS) {
  const per: Record<ArsenalKind, Tally> = { standard: empty(), quickFuse: empty(), wideArea: empty() };
  for (let i = 0; i < MATCHES; i++) {
    const base: ArsenalKind[] = ['standard', 'standard', 'quickFuse', 'wideArea'];
    const rot = i % 4;
    const kinds = base.map((_, k) => base[(k + rot) % 4]!);
    const out = runMatch({
      seed: SEED + i,
      arenaId,
      difficulties: kinds.map(() => DIFF),
      arsenal: kinds,
      settings: { mode: 'crush', game: 'classic', stageHazards: true },
    });
    out.seats.forEach((s, k) => {
      bump(per[kinds[k]!], s, out.winner === k, out.draw);
      bump(mixedAll[kinds[k]!], s, out.winner === k, out.draw);
    });
  }
  mixed[arenaId] = per;
}
report.mixedByArena = mixed;
report.mixedAll = mixedAll;

// ---- B. head-to-head duels (two seats, alternating sides) on every standard arena
const pairs: [ArsenalKind, ArsenalKind][] = [
  ['standard', 'quickFuse'],
  ['standard', 'wideArea'],
  ['quickFuse', 'wideArea'],
];
const duels: Record<string, { a: Tally; b: Tally; draws: number; n: number }> = {};
for (const [a, b] of pairs) {
  const key = `${a} v ${b}`;
  const rec = { a: empty(), b: empty(), draws: 0, n: 0 };
  for (const arenaId of STANDARD_ARENA_IDS) {
    for (let i = 0; i < Math.max(8, Math.floor(MATCHES / 2)); i++) {
      const flip = i % 2 === 1;
      const kinds: ArsenalKind[] = flip ? [b, a] : [a, b];
      const out = runMatch({
        seed: SEED + 5000 + i,
        arenaId,
        difficulties: [DIFF, DIFF],
        arsenal: kinds,
        settings: { mode: 'crush', game: 'classic', stageHazards: true },
      });
      rec.n++;
      if (out.draw) rec.draws++;
      out.seats.forEach((s, k) => {
        const isA = flip ? k === 1 : k === 0;
        bump(isA ? rec.a : rec.b, s, out.winner === k, out.draw);
      });
    }
  }
  duels[key] = rec;
}
report.duels = duels;

// ---- C. tight-corridor index per arena and each kind's win share against the arena's average
report.corridor = Object.fromEntries(STANDARD_ARENA_IDS.map((id) => [id, corridorIndex(id)]));

// ---- D. City Rumble (radial blasts), 8 fighters, Free-for-All, 3 minutes: kills and deaths per seat by kind
const rumble: Record<ArsenalKind, Tally> = { standard: empty(), quickFuse: empty(), wideArea: empty() };
const rumbleArena = 'rumbleLagosIsland';
for (let i = 0; i < RUMBLE_MATCHES; i++) {
  const kinds: ArsenalKind[] = Array.from({ length: 8 }, (_, k) => ARSENAL_KINDS[(k + i) % 3]!);
  const out = runMatch({
    seed: SEED + 9000 + i,
    arenaId: rumbleArena,
    difficulties: kinds.map(() => DIFF),
    arsenal: kinds,
    settings: { mode: 'crush', game: 'deathmatch', durationSec: 180, stageHazards: true },
  });
  out.seats.forEach((s, k) => bump(rumble[kinds[k]!], s, out.winner === k, out.draw));
}
report.rumble = { arena: rumbleArena, fighters: 8, matches: RUMBLE_MATCHES, tallies: rumble };
report.seconds = Math.round((Date.now() - started) / 1000);

// ---- print
const line = (name: string, t: Tally, expectShare: number): string => {
  const [lo, hi] = wilson(t.wins, t.seats);
  return `${name.padEnd(10)} seats ${String(t.seats).padStart(4)}  win ${pct(t.wins / t.seats).padStart(6)} [${pct(lo)}..${pct(hi)}] (fair ${pct(expectShare)})  own-blast deaths ${pct(t.suicides / t.seats).padStart(6)}  gens/seat ${(t.placed / t.seats).toFixed(1)}  kills/seat ${(t.kills / t.seats).toFixed(2)}  survive ${(t.survival / t.seats).toFixed(0)}s`;
};
console.log(`\nSPEC quick ${JSON.stringify(ARSENAL.quickFuse)} wide ${JSON.stringify(ARSENAL.wideArea)}`);
console.log(
  `\nA. Mixed 4-seat lobbies (2 x standard + quick-fuse + wide-area), all ${STANDARD_ARENA_IDS.length} standard arenas x ${MATCHES} matches, ${DIFF} bots`,
);
console.log(line('standard', mixedAll.standard, 0.25) + '   (two seats per match)');
console.log(line('quickFuse', mixedAll.quickFuse, 0.25));
console.log(line('wideArea', mixedAll.wideArea, 0.25));
console.log('\nA2. Per arena win share (fair = 25 % per seat; standard has two seats)  | corridor index');
for (const id of SKIP_MIXED ? [] : STANDARD_ARENA_IDS) {
  const m = mixed[id]!;
  const f = (k: ArsenalKind, seatsPerMatch: number): string =>
    pct(m[k].wins / (m[k].seats / seatsPerMatch)).padStart(6);
  console.log(
    `${id.padEnd(22)} standard/seat ${pct(m.standard.wins / m.standard.seats).padStart(6)}  quick ${f('quickFuse', 1)}  wide ${f('wideArea', 1)}   corridor ${pct((report.corridor as Record<string, number>)[id]!)}`,
  );
}
console.log('\nB. Duels (2 seats, sides alternate): decisive win share of the first named');
for (const [key, r] of Object.entries(duels)) {
  const dec = r.a.wins + r.b.wins;
  const [lo, hi] = wilson(r.a.wins, dec);
  console.log(
    `${key.padEnd(22)} matches ${r.n}  draws ${r.draws}  first wins ${r.a.wins} / second wins ${r.b.wins}  first share of decided ${pct(dec ? r.a.wins / dec : 0)} [${pct(lo)}..${pct(hi)}]`,
  );
}
console.log(
  `\nD. City Rumble ${rumbleArena}, 8 fighters, ${RUMBLE_MATCHES} matches, rotating kinds (fair = equal kills and deaths)`,
);
for (const k of ARSENAL_KINDS) {
  const t = rumble[k];
  console.log(
    `${k.padEnd(10)} seats ${t.seats}  kills/seat ${(t.statKills / t.seats).toFixed(2)}  deaths/seat ${(t.statDeaths / t.seats).toFixed(2)}  K/D ${(t.statKills / Math.max(1, t.statDeaths)).toFixed(2)}`,
  );
}
console.log(`\n(${report.seconds} s)`);
void ARENAS;
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
