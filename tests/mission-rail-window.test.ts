/**
 * Decision RC25: Ebute Metta's rail window says when it opens and closes. The mission told the player to time the fuse,
 * but the only countdown on screen ran to the RAILCAR, about two seconds before the window: a generator laid by it went
 * off on a locked switch. The view's timing is checked against what the simulation then really does.
 */
import { describe, expect, it } from 'vitest';
import { MISSION_IDS, missionView, tick } from '../src/sim';
import { missionPanelModel, railWindowHint } from '../src/ui/missionPanelModel';
import { jumpToPhase, newMission, put } from './mission-helpers';

describe('the rail window timer (Ebute Metta)', () => {
  it.each([0, 1, 2] as const)('phase %i: "opens in", "closes in" and "lay now" are what happens', (phase) => {
    const state = newMission({ id: 'ebuteMetta' }, { seed: 7 });
    if (phase > 0) jumpToPhase(state, phase);
    const fuse = state.config.generator.fuseTicks;
    const seen: { tick: number; open: boolean; remaining: number; layNow: boolean }[] = [];
    const openAt = new Map<number, boolean>();
    for (let i = 0; i < 60 * 70; i++) {
      const v = missionView(state)!;
      const w = v.railWindow!;
      seen.push({ tick: state.tick, open: w.open, remaining: w.remainingTicks, layNow: w.layNow });
      openAt.set(state.tick, w.open);
      // the human stands far from the tracks: no railcar is held back for them
      tick(state, {});
      if (state.mission!.phaseState !== 'active' || state.mission!.phase !== phase) break;
    }
    const last = seen.at(-1)!.tick;
    let changes = 0;
    let lays = 0;
    for (const s of seen) {
      if (s.tick + s.remaining + 2 <= last) {
        // it flips exactly when the timer runs out (within a tick), and not before
        expect(openAt.get(s.tick + s.remaining + 1), `tick ${s.tick}`).toBe(!s.open);
        if (s.remaining > 1) expect(openAt.get(s.tick + s.remaining - 1)).toBe(s.open);
        changes++;
      }
      if (s.tick + fuse + 1 <= last) {
        if (s.layNow) expect(openAt.get(s.tick + fuse + 1), `lay at ${s.tick}`).toBe(true);
        if (s.layNow) lays++;
      }
    }
    expect(changes).toBeGreaterThan(1000);
    expect(lays).toBeGreaterThan(100);
  });

  it.each(['first', 'last'] as const)(
    'a real generator laid on the %s "lay now" tick throws the switch',
    (which) => {
      const layAt = (at: number | null): { ticks: number[]; thrown: boolean } => {
        const state = newMission({ id: 'ebuteMetta' }, { seed: 7 });
        const node = state.mission!.nodes[0]!;
        const ticks: number[] = [];
        for (let i = 0; i < 60 * 24; i++) {
          if (missionView(state)!.railWindow?.layNow) ticks.push(state.tick);
          else if (ticks.length > 0 && at === null) break; // one window's worth
          if (state.tick === at) {
            put(state, 0, node.x, node.y);
            tick(state, { 0: { place: true } });
            put(state, 0, 30, 30);
          } else tick(state, {});
          if (node.done) return { ticks, thrown: true };
        }
        return { ticks, thrown: node.done };
      };
      const { ticks } = layAt(null);
      expect(ticks.length).toBeGreaterThan(60);
      expect(layAt(which === 'first' ? ticks[0]! : ticks.at(-1)!).thrown).toBe(true);
      // the tick before the first one is too early: the switch is still locked when it goes off
      if (which === 'first') expect(layAt(ticks[0]! - 2).thrown).toBe(false);
    },
  );

  it('the panel shows it in place of the general hint, green only when the blast would land in the window', () => {
    const state = newMission({ id: 'ebuteMetta' }, { seed: 7 });
    const hints = new Set<string>();
    for (let i = 0; i < 60 * 30; i++) {
      const v = missionView(state)!;
      const boss = missionPanelModel(v).boss;
      expect(boss.hint).toBe(railWindowHint(v)!.text);
      expect(boss.go === true).toBe(v.railWindow!.layNow);
      hints.add(boss.hint!.replace(/\d+/, 'N'));
      tick(state, {});
    }
    expect([...hints].sort()).toEqual([
      'WINDOW OPEN Ns: LAY NOW',
      'WINDOW OPEN Ns: TOO LATE TO LAY',
      'WINDOW OPENS IN Ns: LAY NOW',
      'WINDOW OPENS IN Ns: WAIT',
    ]);
  });

  it('the railcar’s own warning is named after the railcar, and no other mission has a rail window', () => {
    const state = newMission({ id: 'ebuteMetta' }, { seed: 7 });
    const labels = new Set<string>();
    for (let i = 0; i < 60 * 8; i++) {
      for (const w of missionPanelModel(missionView(state)!).warnings)
        labels.add(w.label.replace(/\d+/, 'N'));
      tick(state, {});
    }
    expect(labels).toEqual(new Set(['RAILCAR Ns']));
    for (const id of MISSION_IDS.filter((m) => m !== 'ebuteMetta')) {
      const v = missionView(newMission({ id }, { seed: 7 }))!;
      expect(v.railWindow, id).toBeUndefined();
      expect(missionPanelModel(v).boss.hint, id).toBe('BREAK THE OBJECTIVE TO EXPOSE');
    }
  });
});
