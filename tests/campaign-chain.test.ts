/**
 * The campaign as one chain (scripts/lib/campaignChain.ts), bounded: all 21 missions in order from an empty save through
 * the app's controllers, with the progression, lock, save / reload / repair and reward checks of the chain on every one.
 * A representative subset is PLAYED for real (a field mission with its door raid, a district boss, the standalone raid,
 * the finale boss); the rest are started through the real flow and given a stated win. The full played campaign is
 * `npm run campaign-chain` (results in docs/measurements/campaign-chain/).
 */
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_SAVE_KEY,
  allSectionMissions,
  bossFor,
  loadSave,
  missionResultCard,
  missionStatus,
  nextMission,
  sectionOfMission,
} from '../src/campaign';
import type { CampaignSave } from '../src/campaign';
import { missionBrief, raidBrief } from '../src/app/missionBrief';
import type { RaidId } from '../src/sim';
import { sectionResultText } from '../src/ui/campaign/sectionModel';
import { MapStore, runChain } from '../scripts/lib/campaignChain';
import type { ChainResult } from '../scripts/lib/campaignChain';

const PLAYED = ['oshodi.approach', 'oshodi.boss', 'ebuteMetta.railYard', 'ojuelegba.boss'];
const missions = allSectionMissions();

/** The save text after each mission, and what the result screen was given. */
const saves = new Map<string, string>();
const shown = new Map<string, string[]>();
let chain: ChainResult;

const run = (): ChainResult =>
  runChain({
    level: 'normal',
    seed: 1,
    play: (def) => PLAYED.includes(def.id),
    onResult: (def, ui, saved) => {
      saves.set(def.id, saved);
      if (ui.sectionResult) shown.set(def.id, sectionResultText(ui.sectionResult).lines);
      else if (ui.result) {
        const { outcome, reward } = ui.result;
        const card = missionResultCard({
          boss: bossFor(outcome.missionId),
          outcome,
          districtName: def.name,
          nextName: null,
          finale: reward.campaignComplete,
          firstClear: reward.firstClear,
          rewardLines: reward.rewards.map((r) => `${r.name}: ${r.description}`),
        });
        shown.set(def.id, [card.title, card.summary, ...card.sections.flatMap((s) => s.items)]);
      }
    },
  });

describe('BREAK THE RING as one chain', () => {
  it('completes all 21 in order from an empty save, every lock, save and reward checked', () => {
    chain = run();
    expect(chain.problems).toEqual([]);
    expect(chain.rows.map((r) => r.id)).toEqual(missions.map((m) => m.id));
    expect(chain.completedMissions).toBe(21);
    expect(chain.campaignCompleted).toBe(true);
    expect(chain.rewards).toBe(7);
    expect(chain.sectionRewards).toBe(14);
    for (const row of chain.rows.filter((r) => !r.simulated)) expect(row.won, row.id).toBe(true);
    // the door raid of the played field mission was played, behind its briefing
    const raids = chain.rows[0]!.attempts.flatMap((a) => a.raids);
    expect(raids.at(-1)).toMatchObject({ result: 'completed', briefed: true });
  }, 60_000);

  it('every mission has objective text before play and a result with its reward', () => {
    for (const m of missions) {
      const brief = missionBrief(m.id)!;
      expect(brief.objective.line, m.id).toMatch(/\S+ /);
      expect(brief.action.join(' ').length, m.id).toBeGreaterThan(10);
      const lines = shown.get(m.id)!.join(' | ');
      expect(lines, m.id).toContain(m.reward!.name);
      if (m.format !== 'boss') expect(lines, m.id).toContain(m.ringWeakened!);
    }
  });

  it('every raid briefing names its cargo and how to get out', () => {
    const raids = missions.flatMap((m) =>
      m.format === 'raid' ? [m.missionRef as RaidId] : (m.doors ?? []).map((d) => d.raidId as RaidId),
    );
    expect(raids.length).toBeGreaterThanOrEqual(7);
    for (const id of raids) {
      const b = raidBrief(id);
      expect(b.objective.line, id).toMatch(/^DESTROY \d+ MARKED CARGO$/);
      expect(b.exit, id).toMatch(/exit opens .*walk onto it/);
    }
  });

  it('every boss briefing says what exposes him and how often to blast him', () => {
    for (const m of missions.filter((x) => x.format === 'boss')) {
      const boss = bossFor(sectionOfMission(m.id)!.districtId as Parameters<typeof bossFor>[0]);
      expect(boss.exposeObjective, m.id).toMatch(/expos|brings (him|her)/);
      const text = missionBrief(m.id)!.action.join(' ');
      expect(text, m.id).toContain(`exposes ${boss.name}`);
      expect(text, m.id).toContain('USE GENERATOR BLASTS');
    }
  });

  it('old, partial and damaged saves made from the chain still load at the right mission', () => {
    const mid = saves.get('mushin.market')!; // five missions cleared
    const load = (text: string): CampaignSave | null => {
      const store = new MapStore();
      store.setItem(CAMPAIGN_SAVE_KEY, text);
      return loadSave(store);
    };
    const parsed = JSON.parse(mid) as Record<string, unknown>;
    const without = (...keys: string[]): string =>
      JSON.stringify(Object.fromEntries(Object.entries(parsed).filter(([k]) => !keys.includes(k))));

    // partial: the derived parts are missing, or say nothing true
    for (const text of [
      without('sections', 'rewards', 'unlocks', 'flags', 'sectionRewards', 'upgrades'),
      JSON.stringify({ ...parsed, rewards: 'junk', flags: 12, sections: null }),
    ]) {
      const s = load(text)!;
      expect(nextMission(s)?.missionId).toBe('mushin.boss');
      expect(s.rewards).toEqual((parsed as unknown as CampaignSave).rewards);
    }
    // version 1 (districts only): the liberated district is kept whole, the unfinished one starts again
    const v1 = load(JSON.stringify({ ...parsed, version: 1, missions: undefined, sections: undefined }))!;
    expect(missionStatus(v1, 'oshodi.boss')).toBe('cleared');
    expect(nextMission(v1)?.missionId).toBe('mushin.approach');
    // the pre-release shape
    const v0 = load(JSON.stringify({ cleared: ['oshodi'] }))!;
    expect(nextMission(v0)?.missionId).toBe('mushin.approach');
    // damaged beyond reading, or from a newer build: no save, never a throw
    for (const text of [mid.slice(0, mid.length / 2), '[1,2]', JSON.stringify({ ...parsed, version: 99 })])
      expect(load(text), text.slice(0, 40)).toBeNull();

    // and a repaired save goes on: the chain resumes it to the end
    const store = new MapStore();
    store.setItem(CAMPAIGN_SAVE_KEY, without('sections', 'rewards', 'flags'));
    const rest = runChain({ level: 'normal', seed: 1, from: 6, store, play: () => false });
    expect(rest.problems).toEqual([]);
    expect(rest.completedMissions).toBe(21);
  }, 60_000);
});
