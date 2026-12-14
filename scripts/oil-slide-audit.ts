/**
 * READ-ONLY audit: is a forced oil slide into a generator blast unfair? (docs/CAREER_ARSENAL_HAZARDS.md, "Oil slide into a
 * blast"). It changes no rule: it only builds states with the shipped sim and watches what happens.
 *
 *   npx tsx scripts/oil-slide-audit.ts [--matches N] [--out file.json]
 *
 *  A. GEOMETRY   every standard arena: the oil tiles (arena traps + endgame waves), where a step onto one leads, how far the
 *                forced movement goes, and whether it can chain into another oil tile.
 *  B. TIMELINE   one oil tile and a generator lane across the slide path, sweeping the moment of detonation: when is a
 *                sliding player caught, and how long had the lane been drawn?
 *  C. SAMPLE     bot matches with stage hazards: every oil trigger, whether a drawn / burning lane already covered the
 *                slide path at that moment, and what happened to the player.
 */
import { writeFileSync } from 'node:fs';
import { createBot } from '../src/ai';
import {
  DEFAULT_CONFIG,
  DIR_VEC,
  STANDARD_ARENA_IDS,
  createGame,
  observe,
  previewBlast,
  tick,
} from '../src/sim';
import type { Intents } from '../src/sim';
import { Tile } from '../src/sim/types';
import { addGenerator, put, sandbox } from '../tests/helpers';

const args = process.argv.slice(2);
const opt = (n: string, d: string): string => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? (args[i + 1] ?? d) : d;
};
const MATCHES = Number(opt('matches', '12'));
const OUT = opt('out', '');

const SLIDE = DEFAULT_CONFIG.hazards.oilSlideTiles;
const STEP = DEFAULT_CONFIG.movement.stepTicksBySpeedLevel[0]!;
const WARN_TICKS = 100; // the blast lane is drawn for the last 100 ticks of any fuse (OverlayViews)
const DIRS = ['left', 'right', 'up', 'down'] as const;

const report: Record<string, unknown> = {};
const out = (s = ''): void => console.log(s);

// ---------------------------------------------------------------- A. geometry
function geometry(): void {
  out(
    'A. Geometry of oil slides on the nine standard arenas (open floor at the start; soft blocks count as walls)',
  );
  out(
    `   oil slide = ${SLIDE} extra tiles after the step onto the oil, no steering, slowest walking pace ${STEP} ticks per tile`,
  );
  const rows: Record<string, unknown>[] = [];
  for (const id of STANDARD_ARENA_IDS) {
    const s = createGame({
      seed: 3,
      arenaId: id,
      players: [0, 1].map((i) => ({ name: `P${i}`, characterId: 'streetBaller' as const, isBot: false })),
      settings: { stageHazards: true },
    });
    const oil = new Set<number>();
    for (const [k, v] of Object.entries(s.floorHazards)) if (v === 'oil') oil.add(Number(k));
    for (const w of s.endgameTraps.waves) for (const t of w) if (t.kind === 'oil') oil.add(t.index);
    let configs = 0;
    let chained = 0;
    let blocked = 0;
    let totalForced = 0;
    let longest = 0;
    const open = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < s.width && y < s.height && s.tiles[y * s.width + x] === Tile.Empty;
    for (const idx of oil) {
      const ox = idx % s.width;
      const oy = Math.floor(idx / s.width);
      for (const d of DIRS) {
        const v = DIR_VEC[d];
        if (!open(ox - v.dx, oy - v.dy)) continue; // no way to step onto it in this direction
        configs++;
        let x = ox;
        let y = oy;
        let forced = 0;
        let remaining = SLIDE;
        while (remaining > 0 && open(x + v.dx, y + v.dy)) {
          x += v.dx;
          y += v.dy;
          forced++;
          remaining--;
          if (oil.has(y * s.width + x)) {
            remaining = SLIDE; // a step that starts onto another live oil tile restarts the slide
            chained++;
          }
          if (forced > 30) break;
        }
        if (forced === 0) blocked++;
        totalForced += forced;
        longest = Math.max(longest, forced);
      }
    }
    rows.push({
      arena: id,
      oilTiles: oil.size,
      configs,
      chained,
      blocked,
      meanForced: configs ? totalForced / configs : 0,
      longest,
    });
    out(
      `   ${id.padEnd(22)} oil tiles ${String(oil.size).padStart(3)}  entries ${String(configs).padStart(3)}  ` +
        `chained ${String(chained).padStart(3)}  slide stopped at once ${String(blocked).padStart(3)}  ` +
        `mean forced ${(configs ? totalForced / configs : 0).toFixed(2)}  longest ${longest}`,
    );
  }
  report.geometry = rows;
}

// ---------------------------------------------------------------- B. timeline
function corridor(min = 9): { y: number; x0: number } {
  const s = sandbox({ players: 2 });
  for (let y = 0; y < s.height; y++) {
    let run0 = 0;
    for (let x = 0; x < s.width; x++) {
      run0 = s.tiles[y * s.width + x] === Tile.Empty ? run0 + 1 : 0;
      if (run0 >= min) return { y, x0: x - (min - 1) };
    }
  }
  throw new Error('no open corridor on the sandbox arena');
}

/** The slide into a lane: the generator detonates `t` ticks after the player's step onto the oil begins. */
function timelineTrial(t: number): boolean {
  const { y, x0 } = corridor();
  const s = sandbox({ players: 2 });
  const px = x0 + 1;
  put(s, 0, px, y);
  put(s, 1, 1, s.height - 2);
  const oilX = px + 1;
  s.floorHazards[y * s.width + oilX] = 'oil';
  // the lane covers the two tiles after the oil (3 tiles of range from the generator, 4 tiles beyond the player)
  addGenerator(s, { ownerId: 1, x: px + 5, y, range: 3, timer: Math.max(1, t) });
  for (let i = 0; i < t + DEFAULT_CONFIG.generator.flameTicks + 4 * STEP; i++) {
    tick(s, { 0: { move: i === 0 ? 'right' : 'left' } } as Intents); // step onto the oil, then run back out of the lane
    if (!s.players[0]!.alive) return true;
  }
  return !s.players[0]!.alive;
}

function timeline(): void {
  out('');
  out(
    `B. Timeline: step onto oil at tick 0, slide ${SLIDE} tiles (no steering), then run back out of the lane`,
  );
  out(
    `   The lane is drawn when the fuse has ${WARN_TICKS} ticks (${(WARN_TICKS / 60).toFixed(2)} s) left; the whole slide lasts about ${(SLIDE + 1) * STEP} ticks.`,
  );
  const caught: number[] = [];
  for (let t = 1; t <= 200; t++) if (timelineTrial(t)) caught.push(t);
  const hi = caught[caught.length - 1];
  const contiguous = caught.length > 0 && caught.every((t, k) => t === caught[0]! + k);
  report.timeline = { caught: caught.length, firstTick: caught[0], lastTick: hi, contiguous };
  if (hi === undefined) {
    out('   the player is never caught in this setup');
    return;
  }
  out(
    `   caught only when the detonation falls ${caught[0]}..${hi} ticks after the step begins (${contiguous ? 'one window' : 'several windows'})`,
  );
  out(
    `   a detonation ${hi + 1} or more ticks after the step lets the player run out in time (${((hi + 1) / 60).toFixed(2)} s)`,
  );
  out(
    `   so a caught player stepped onto the oil when the lane had ALREADY been drawn for at least ${WARN_TICKS - hi} ticks (${((WARN_TICKS - hi) / 60).toFixed(2)} s)` +
      `${hi >= WARN_TICKS ? ' (not guaranteed: the window reaches past the drawing time)' : ''}`,
  );
}

/**
 * A rival lays a generator the moment a player steps onto a CHAIN of K oil tiles (each step that starts on live oil restarts the
 * slide): the lane covers where the slide ends. `fuse` is the generator's timed fuse. Does the player get out?
 */
function chainTrial(k: number, fuse: number): boolean {
  const s = sandbox({ players: 2 });
  const y = 1;
  for (let x = 0; x < s.width; x++) s.tiles[y * s.width + x] = Tile.Empty; // an open row (the audit's own corridor)
  const px = 0;
  put(s, 0, px, y);
  put(s, 1, 1, s.height - 2);
  for (let i = 1; i <= k; i++) s.floorHazards[y * s.width + px + i] = 'oil';
  addGenerator(s, { ownerId: 1, x: px + k + 4, y, range: 3, timer: fuse });
  for (let i = 0; i < fuse + DEFAULT_CONFIG.generator.flameTicks + 6 * STEP; i++) {
    // the first step onto the oil; afterwards the player only runs back out of the lane
    tick(s, { 0: { move: i === 0 ? 'right' : 'left' } } as Intents);
    if (!s.players[0]!.alive) return true;
  }
  return false;
}

function chains(): void {
  const fuses = [
    ['Quick-Fuse 1.8 s', 108],
    ['Standard 3.0 s', 180],
    ['Wide-Area 4.0 s', 240],
  ] as const;
  out('');
  out(
    'B2. A rival lays a generator the instant a player steps onto a chain of K live oil tiles; the lane covers where the slide ends',
  );
  out(
    '    (chains exist: see the "chained" column of A; the player has no steering until the slide ends, then runs back out)',
  );
  const rows: Record<string, unknown>[] = [];
  for (let k = 1; k <= 8; k++) {
    const forcedTicks = (k + SLIDE) * STEP; // the step onto the first oil, then k-1 chained steps, then the slide
    const line = fuses.map(([name, f]) => `${name}: ${chainTrial(k, f) ? 'CAUGHT' : 'escapes'}`).join('   ');
    out(`    K=${k}  forced movement ~${forcedTicks} ticks (${(forcedTicks / 60).toFixed(2)} s)   ${line}`);
    rows.push({
      k,
      forcedTicks,
      results: Object.fromEntries(fuses.map(([name, f]) => [name, chainTrial(k, f)])),
    });
  }
  report.chains = rows;
}

// ---------------------------------------------------------------- C. sample
interface Trigger {
  pid: number;
  tick: number;
  path: number[];
  visibleAtTrigger: boolean;
  burningAtTrigger: boolean;
  died: boolean;
  chain: boolean;
}

function sample(): void {
  out('');
  out(
    `C. Stress sample with stage hazards: ${MATCHES} matches on each of ${STANDARD_ARENA_IDS.length} arenas; seat 0 is a RANDOM WALKER (stands in for a careless human; the standard bots never step on oil at all), seats 1-3 are standard bots`,
  );
  const triggers: Trigger[] = [];
  for (const arenaId of STANDARD_ARENA_IDS) {
    for (let m = 0; m < MATCHES; m++) {
      const seed = 700 + m;
      const s = createGame({
        seed,
        arenaId,
        players: ['streetBaller', 'lekkiBoy', 'campusQueen', 'streetBaller'].map((characterId, i) => ({
          name: `P${i}`,
          characterId: characterId as 'streetBaller',
          isBot: true,
          difficulty: 'standard' as const,
        })),
        settings: { mode: 'crush', game: 'classic', stageHazards: true },
      });
      const bots = s.players.map((_, i) =>
        createBot({ difficulty: 'standard', seed: seed * 31 + i, playerId: i }),
      );
      const open: Trigger[] = [];
      const pending = new Map<number, Trigger>();
      let rng = seed * 2654435761;
      let dir: (typeof DIRS)[number] = 'right';
      for (let n = 0; n < 10800 && s.match.phase !== 'ended'; n++) {
        const intents: Intents = {};
        s.players.forEach((p, i) => {
          if (p.alive) intents[i] = bots[i]!.decide(observe(s, i));
        });
        if (s.players[0]!.alive) {
          if (n % 8 === 0) {
            rng = (Math.imul(rng, 1103515245) + 12345) >>> 0;
            dir = DIRS[(rng >>> 16) % 4]!;
          }
          intents[0] = { move: dir };
        }
        const ev = tick(s, intents);
        for (const e of ev) {
          if (e.type === 'hazardTriggered' && e.kind === 'oil') {
            const p = s.players[e.playerId]!;
            const v = DIR_VEC[p.slide?.dir ?? p.facing];
            const path: number[] = [];
            let x = p.x;
            let y = p.y;
            for (let k = 0; k < SLIDE; k++) {
              x += v.dx;
              y += v.dy;
              if (x < 0 || y < 0 || x >= s.width || y >= s.height || s.tiles[y * s.width + x] !== Tile.Empty)
                break;
              path.push(y * s.width + x);
            }
            const lanes = new Set<number>();
            for (const g of s.generators)
              if (g.mode === 'timed' && g.timer <= WARN_TICKS)
                for (const t of previewBlast(s, g)) lanes.add(t);
            const burning = new Set(s.flames.map((f) => f.y * s.width + f.x));
            const t: Trigger = {
              pid: e.playerId,
              tick: s.tick,
              path,
              visibleAtTrigger: path.some((i) => lanes.has(i)),
              burningAtTrigger: path.some((i) => burning.has(i)),
              died: false,
              chain: false,
            };
            pending.set(e.playerId, t);
            open.push(t);
          }
          if (e.type === 'playerEliminated') {
            const t = pending.get(e.playerId);
            if (t && s.tick - t.tick <= (SLIDE + 3) * STEP && e.cause.kind === 'flame') t.died = true;
          }
        }
      }
      triggers.push(...open);
    }
  }
  const died = triggers.filter((t) => t.died);
  const diedVisible = died.filter((t) => t.visibleAtTrigger || t.burningAtTrigger);
  const visible = triggers.filter((t) => t.visibleAtTrigger || t.burningAtTrigger);
  out(
    `   oil triggers ${triggers.length}; a drawn or burning lane already covered the slide path in ${visible.length}`,
  );
  out(`   killed by flame during or just after the slide: ${died.length}`);
  out(`     of those, the lane was already drawn / burning when the step began: ${diedVisible.length}`);
  out(
    `     of those, nothing was drawn yet when the step began (a chain reaction or a kicked generator): ${died.length - diedVisible.length}`,
  );
  report.sample = {
    arenas: STANDARD_ARENA_IDS.length,
    matches: MATCHES,
    triggers: triggers.length,
    visibleAtTrigger: visible.length,
    died: died.length,
    diedWithLaneVisible: diedVisible.length,
    diedWithNothingVisible: died.length - diedVisible.length,
  };
}

geometry();
timeline();
chains();
sample();
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
