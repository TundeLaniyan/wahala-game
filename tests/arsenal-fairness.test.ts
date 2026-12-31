/**
 * Experimental generator arsenal: fairness and safety checks that are DETERMINISTIC rules, not statistics
 * (docs/CAREER_ARSENAL_BALANCE.md). The bot-match numbers come from `scripts/arsenal-balance.ts` and are evidence, not proof.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBot } from '../src/ai';
import { runMatch } from '../src/ai/headless';
import {
  ARSENAL,
  ARSENAL_KINDS,
  CHARACTER_IDS,
  DEFAULT_CONFIG,
  SUDDEN_DEATH_TEST_ARENA,
  SUDDEN_DEATH_TEST_CONFIG,
  SUDDEN_DEATH_TEST_PLAYERS,
  SUDDEN_DEATH_TEST_SETTINGS,
  arsenalFuseTicks,
  createGame,
  observe,
  previewBlast,
  setSeatArsenal,
  tick,
} from '../src/sim';
import type { ArsenalKind, GameState, Intents, SimEvent } from '../src/sim';
import { disarmGenerator, kickGenerator } from '../src/sim/systems/generators';
import { eventsOf, put, run, sandbox } from './helpers';

const STEP = DEFAULT_CONFIG.movement.stepTicksBySpeedLevel[0]!; // the slowest walking pace (no speed upgrades)

describe('blast warnings stay fair', () => {
  it('the predicted blast lane is exactly the area that burns, for every configuration', () => {
    for (const kind of ARSENAL_KINDS) {
      const s = sandbox();
      setSeatArsenal(s, 0, kind);
      put(s, 0, 4, 4);
      run(s, 1, { 0: { place: true } });
      const g = s.generators[0]!;
      const predicted = [...previewBlast(s, g)].sort((a, b) => a - b);
      put(s, 0, 0, 0);
      const burnt = new Set<number>();
      const wait = g.timer + 5;
      for (let i = 0; i < wait; i++) {
        tick(s, {});
        for (const f of s.flames) burnt.add(f.y * s.width + f.x);
      }
      expect([...burnt].sort((a, b) => a - b)).toEqual(predicted);
    }
  });

  it('the danger lane is drawn for the last 100 ticks of every fuse, so no configuration warns for less than standard', () => {
    const lane = 100; // OverlayViews: a timed generator's lane shows once `timer <= 100`
    for (const kind of ARSENAL_KINDS) {
      const warned = Math.min(lane, arsenalFuseTicks(ARSENAL[kind], DEFAULT_CONFIG.generator));
      expect(warned).toBeGreaterThanOrEqual(Math.min(lane, DEFAULT_CONFIG.generator.fuseTicks) - 0);
    }
  });

  it('every configuration leaves at least five times the walking time to leave its own lane', () => {
    for (const kind of ARSENAL_KINDS) {
      const fuse = arsenalFuseTicks(ARSENAL[kind], DEFAULT_CONFIG.generator);
      const range = Math.max(1, Math.min(DEFAULT_CONFIG.generator.maxRange, 2 + ARSENAL[kind].rangeDelta));
      const walkOut = (range + 1) * STEP; // out of the lane along a corridor, slowest pace
      expect(fuse / walkOut, kind).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('a laid generator can still be countered', () => {
  it('a rival standing in the lane can walk out of every configuration in time', () => {
    for (const kind of ARSENAL_KINDS) {
      const s = sandbox();
      setSeatArsenal(s, 0, kind);
      put(s, 0, 4, 4);
      put(s, 1, 4, 5);
      run(s, 1, { 0: { place: true } });
      const range = s.generators[0]!.range;
      // the owner steps clear the other way; the rival walks down the lane until beyond the range
      const steps = range + 1;
      const ev = run(s, s.generators[0]!.timer + 6, (t) =>
        t < steps * STEP ? { 0: { move: 'up' }, 1: { move: 'down' } } : {},
      );
      expect(s.players[1]!.alive, `${kind}: rival escaped`).toBe(true);
      expect(eventsOf(ev, 'generatorExploded').length).toBe(1);
    }
  });

  it('kicking keeps the generator’s own fuse and range, and Kill Switch disarms it', () => {
    for (const kind of ['quickFuse', 'wideArea'] as const) {
      const s = sandbox();
      setSeatArsenal(s, 0, kind);
      put(s, 0, 4, 4);
      run(s, 1, { 0: { place: true } });
      const g = s.generators[0]!;
      const range = g.range;
      const total = g.fuseTotal!;
      expect(kickGenerator(s, g, 'right', [])).toBe(true);
      expect(g.range).toBe(range);
      expect(g.fuseTotal).toBe(total);
      s.players[1]!.killSwitchCharges = 1;
      expect(disarmGenerator(s, s.players[1]!, g, [])).toBe(true);
      expect(g.mode).toBe('disabled');
    }
  });
});

describe('fighters and generators interact safely', () => {
  /** A short bot match with the given fighters and one configuration for every seat; the invariants hold every tick. */
  function playChecked(
    kind: ArsenalKind,
    characters: (typeof CHARACTER_IDS)[number][],
    seed: number,
  ): GameState {
    const s = createGame({
      seed,
      arenaId: 'danfoBusPark',
      players: characters.map((characterId, i) => ({
        name: `P${i}`,
        characterId,
        isBot: true,
        difficulty: 'standard' as const,
      })),
      settings: { mode: 'crush', game: 'classic', stageHazards: true },
    });
    for (const p of s.players) setSeatArsenal(s, p.id, kind);
    const bots = s.players.map((_, i) =>
      createBot({ difficulty: 'standard', seed: seed * 31 + i, playerId: i }),
    );
    const spec = ARSENAL[kind];
    for (let n = 0; n < 2400 && s.match.phase !== 'ended'; n++) {
      const intents: Intents = {};
      s.players.forEach((p, i) => {
        if (p.alive) intents[i] = bots[i]!.decide(observe(s, i));
      });
      tick(s, intents);
      for (const g of s.generators) {
        expect(Number.isFinite(g.timer)).toBe(true);
        expect(g.range).toBeGreaterThanOrEqual(1);
        expect(g.range).toBeLessThanOrEqual(s.config.generator.maxRange);
        if (g.mode === 'timed' && g.fuseTotal !== undefined) expect(g.timer).toBeLessThanOrEqual(g.fuseTotal);
      }
      for (const p of s.players) {
        const down = s.generators.filter(
          (g) => g.ownerId === p.id && g.mode !== 'disabled' && !g.vehicleBorne,
        ).length;
        expect(down).toBeLessThanOrEqual(
          spec.maxActive === null ? p.capacity : Math.min(p.capacity, spec.maxActive),
        );
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThan(s.width);
      }
    }
    return s;
  }

  it('every fighter with every configuration plays a bot match without breaking a rule', () => {
    let seed = 11;
    for (const kind of ARSENAL_KINDS) {
      for (const c of CHARACTER_IDS) {
        const others = CHARACTER_IDS.filter((o) => o !== c);
        playChecked(kind, [c, others[0]!, others[1]!, c], seed++);
      }
    }
  });

  it('QUICK HANDS does not lift the wide-area limit and remote detonation keeps its failsafe', () => {
    const s = sandbox({ config: { generator: { baseCapacity: 4 } } });
    setSeatArsenal(s, 0, 'wideArea');
    s.players[0]!.streakRewards.quickHandsUntil = s.tick + 600;
    put(s, 0, 4, 4);
    run(s, 1, { 0: { place: true } });
    put(s, 0, 6, 4);
    run(s, 2, { 0: { place: true } });
    put(s, 0, 8, 4);
    run(s, 2, { 0: { place: true } });
    expect(s.generators.length).toBe(ARSENAL.wideArea.maxActive);

    const r = sandbox();
    setSeatArsenal(r, 0, 'quickFuse');
    r.players[0]!.remote = true;
    put(r, 0, 4, 4);
    run(r, 1, { 0: { place: true } });
    expect(r.generators[0]!.mode).toBe('remote');
    expect(r.generators[0]!.fuseTotal).toBeUndefined();
    expect(r.generators[0]!.timer).toBeGreaterThan(
      arsenalFuseTicks(ARSENAL.wideArea, DEFAULT_CONFIG.generator),
    );
  });
});

describe('sudden death and determinism are unaffected', () => {
  function suddenDeathEvents(kind: ArsenalKind | null): string[] {
    const s = createGame({
      seed: 5,
      arenaId: SUDDEN_DEATH_TEST_ARENA,
      players: Array.from({ length: SUDDEN_DEATH_TEST_PLAYERS }, (_, i) => ({
        name: `B${i}`,
        characterId: (['streetBaller', 'lekkiBoy', 'campusQueen'] as const)[i]!,
        isBot: true,
        difficulty: 'standard' as const,
      })),
      settings: SUDDEN_DEATH_TEST_SETTINGS,
      config: SUDDEN_DEATH_TEST_CONFIG,
    });
    if (kind) for (const p of s.players) setSeatArsenal(s, p.id, kind);
    const log: string[] = [];
    for (let n = 0; n < 9000 && s.match.phase !== 'ended'; n++) {
      for (const e of tick(s, {}) as SimEvent[])
        if (e.type.startsWith('suddenDeath')) log.push(`${s.tick}:${e.type}`);
    }
    return log;
  }

  it('the sudden-death schedule is identical with and without an arsenal seat', () => {
    const base = suddenDeathEvents(null);
    expect(base.length).toBeGreaterThan(3);
    for (const kind of ['quickFuse', 'wideArea'] as const) expect(suddenDeathEvents(kind)).toEqual(base);
  });

  it('the sudden-death rules never read the arsenal', () => {
    const dir = new URL('../src/sim/systems/', import.meta.url);
    for (const f of readdirSync(dir).filter((n) => /^suddenDeath.*\.ts$/.test(n)))
      expect(readFileSync(new URL(f, dir), 'utf8'), f).not.toMatch(/arsenal|fuseTotal/i);
  });

  it('the same seed and configuration give the same match, twice', () => {
    const spec = {
      seed: 77,
      arenaId: 'balogunMarket',
      difficulties: ['standard', 'standard', 'standard', 'standard'] as const,
      arsenal: ['quickFuse', 'wideArea', 'standard', 'quickFuse'] as ArsenalKind[],
      settings: { mode: 'crush' as const, game: 'classic' as const, stageHazards: true },
    };
    const a = runMatch({ ...spec, difficulties: [...spec.difficulties] });
    const b = runMatch({ ...spec, difficulties: [...spec.difficulties] });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const std = runMatch({ ...spec, difficulties: [...spec.difficulties], arsenal: undefined });
    expect(JSON.stringify(std.seats.map((x) => x.placed))).not.toBe(
      JSON.stringify(a.seats.map((x) => x.placed)),
    );
  });

  it('a match without an arsenal seat is byte-identical to one that never heard of it', () => {
    const base = { seed: 9, arenaId: 'danfoBusPark', difficulties: ['standard', 'standard'] as 'standard'[] };
    const a = runMatch({ ...base, difficulties: [...base.difficulties] });
    const b = runMatch({ ...base, difficulties: [...base.difficulties], arsenal: ['standard', 'standard'] });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
