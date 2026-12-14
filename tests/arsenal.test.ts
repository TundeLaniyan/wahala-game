/**
 * Experimental generator arsenal (docs/CAREER_ARSENAL_STAGE_A.md): configuration integrity, the local-only guard, and that
 * the standard generator and every match without an arsenal seat are unchanged.
 */
import { describe, expect, it } from 'vitest';
import {
  ARSENAL,
  ARSENAL_KINDS,
  DEFAULT_CONFIG,
  arsenalAllowed,
  arsenalFuseTicks,
  arsenalRange,
  createGame,
  generatorFuseTotal,
  setSeatArsenal,
} from '../src/sim';
import { eventsOf, put, run, sandbox } from './helpers';

const G = DEFAULT_CONFIG.generator;

describe('arsenal definitions', () => {
  it('lists exactly the three configurations, standard first and unchanged', () => {
    expect([...ARSENAL_KINDS]).toEqual(['standard', 'quickFuse', 'wideArea']);
    expect(ARSENAL.standard).toMatchObject({ fuseScale: 1, rangeDelta: 0, maxActive: null });
    expect(arsenalFuseTicks(ARSENAL.standard, G)).toBe(G.fuseTicks);
    expect(arsenalRange(ARSENAL.standard, 3, G)).toBe(3);
  });

  it('quick-fuse is shorter and smaller; wide-area is longer and larger, with a limit', () => {
    expect(arsenalFuseTicks(ARSENAL.quickFuse, G)).toBeLessThan(G.fuseTicks);
    expect(arsenalRange(ARSENAL.quickFuse, 2, G)).toBeLessThan(2);
    expect(arsenalFuseTicks(ARSENAL.wideArea, G)).toBeGreaterThan(G.fuseTicks);
    expect(arsenalRange(ARSENAL.wideArea, 2, G)).toBeGreaterThan(2);
    expect(ARSENAL.wideArea.maxActive).not.toBeNull();
  });

  it('keeps the warning fair: every fuse is at least the warning floor and ranges stay in 1 .. maxRange', () => {
    for (const k of ARSENAL_KINDS) {
      // the escape from a standard-range blast along a corridor takes (range + 1) steps at the slowest walking pace
      const escape =
        (ARSENAL[k].id === 'wideArea' ? 3 : 2) * DEFAULT_CONFIG.movement.stepTicksBySpeedLevel[0]!;
      expect(arsenalFuseTicks(ARSENAL[k], G)).toBeGreaterThanOrEqual(escape * 2);
      for (let base = 1; base <= G.maxRange; base++) {
        const r = arsenalRange(ARSENAL[k], base, G);
        expect(r).toBeGreaterThanOrEqual(1);
        expect(r).toBeLessThanOrEqual(G.maxRange);
      }
    }
  });
});

describe('arsenal in a local match', () => {
  it('a seat with no arsenal lays exactly the standard generator (no extra field)', () => {
    const s = sandbox();
    put(s, 0, 4, 4);
    run(s, 1, { 0: { place: true } });
    const g = s.generators[0]!;
    expect(g.timer).toBe(G.fuseTicks - 1); // laid, then counted down once by the tick that laid it
    expect(g.range).toBe(s.players[0]!.range);
    expect('fuseTotal' in g).toBe(false);
    expect(s.players[0]!.arsenal).toBeUndefined();
  });

  it('quick-fuse lays a shorter fuse and a smaller range, and explodes on that schedule', () => {
    const s = sandbox();
    expect(setSeatArsenal(s, 0, 'quickFuse')).toBe(true);
    put(s, 0, 4, 4);
    run(s, 1, { 0: { place: true } });
    const g = s.generators[0]!;
    expect(g.range).toBe(Math.max(1, s.players[0]!.range - 1));
    expect(g.fuseTotal).toBe(arsenalFuseTicks(ARSENAL.quickFuse, G));
    expect(generatorFuseTotal(g, G)).toBe(g.fuseTotal);
    // move out of the way and wait for the blast
    const ev = run(s, g.fuseTotal! + 5, { 0: { move: 'left' } });
    expect(eventsOf(ev, 'generatorExploded').length).toBe(1);
  });

  it('wide-area lays a longer fuse, a larger range and holds only its limit at once', () => {
    const s = sandbox({ config: { generator: { baseCapacity: 3 } } });
    expect(setSeatArsenal(s, 0, 'wideArea')).toBe(true);
    put(s, 0, 4, 4);
    run(s, 1, { 0: { place: true } });
    const g = s.generators[0]!;
    expect(g.range).toBe(Math.min(G.maxRange, s.players[0]!.range + 1));
    expect(g.fuseTotal).toBe(arsenalFuseTicks(ARSENAL.wideArea, G));
    put(s, 0, 6, 4);
    run(s, 1, { 0: { place: true } });
    put(s, 0, 8, 4);
    run(s, 1, { 0: { place: true } });
    expect(s.generators.length).toBe(ARSENAL.wideArea.maxActive); // the third one is refused
  });

  it('switching back to standard clears the configuration', () => {
    const s = sandbox();
    setSeatArsenal(s, 0, 'wideArea');
    setSeatArsenal(s, 0, 'standard');
    expect(s.players[0]!.arsenal).toBeUndefined();
  });

  it('never applies to a seat that does not exist', () => {
    const s = sandbox();
    expect(setSeatArsenal(s, 99, 'quickFuse')).toBe(false);
  });
});

describe('arsenal is local-only', () => {
  it('refuses a campaign mission and a raid state (and so every online-style state without local settings)', () => {
    const s = sandbox();
    expect(arsenalAllowed(s)).toBe(true);
    const mission = { ...s, mission: {} as never };
    expect(arsenalAllowed(mission)).toBe(false);
    expect(setSeatArsenal(mission as never, 0, 'quickFuse')).toBe(false);
    const raid = { ...s, raid: {} as never };
    expect(arsenalAllowed(raid)).toBe(false);
  });

  it('createGame never sets it: a fresh match has no arsenal seat', () => {
    const s = createGame({
      seed: 3,
      players: [
        { name: 'A', characterId: 'streetBaller', isBot: false },
        { name: 'B', characterId: 'lekkiBoy', isBot: true, difficulty: 'rookie' },
      ],
    });
    expect(s.players.every((p) => p.arsenal === undefined)).toBe(true);
  });
});
