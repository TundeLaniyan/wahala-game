/**
 * THE CAMPAIGN AS ONE CHAIN (docs/CAMPAIGN_ACCEPTANCE_PLAN.md section 5): all 21 BREAK THE RING missions from an empty
 * save, in order, through the app's own `CampaignController` and `MatchController` (headless: a no-op renderer, the input
 * port is the scripted player). So the unlock rules, the briefings, the door hand-off into a real raid, the result
 * application, the save and the reload are the game's, not a copy of them. The players are the repository's scripted
 * players and use ordinary intents only (walk, A = generator, B = context special); enemies are the real bots. Nothing
 * resolves a raid or writes a result: a mission is won by playing it, or it is retried (the real Retry), up to
 * `attempts` times, and every attempt is reported. Deterministic for (level, seed). Simulated play, never a person.
 *
 * Every mission is checked: it is the next one "Continue" would open, it is available and the one after it is locked;
 * after its result the save is read back, repaired and loaded by a FRESH controller, and must be identical.
 */
import { createBot } from '../../src/ai';
import {
  allSectionMissions,
  allSections,
  bestStarsOf,
  loadSave,
  missionStatus,
  nextMission,
  partsEarned,
  partsForStars,
  repairSave,
  sectionOfMission,
  CAMPAIGN_SAVE_KEY,
  UPGRADE_KINDS,
} from '../../src/campaign';
import type { CampaignSave, KeyValueStore, SectionMissionDef } from '../../src/campaign';
import { CampaignController } from '../../src/app/campaign';
import type { CampaignUi } from '../../src/app/campaignState';
import { MatchController } from '../../src/app/MatchController';
import { MENU_HOME } from '../../src/app/menu';
import type { InputPort, MissionHost, RendererPort } from '../../src/app/ports';
import { DEFAULT_GAME_SETTINGS } from '../../src/app/settings';
import { useGameStore } from '../../src/app/store';
import { FINALE_MISSION_ID, RAID_DEFS, MISSION_DEFS, getFieldMission } from '../../src/sim';
import type { CampaignLevel, GameState, Intent, MissionId, RaidId, SimEvent } from '../../src/sim';
import { BossAgent } from './bossFight';
import { BossHuman } from './bossHuman';
import { DistrictHuman } from './districtPlay';
import { FAIR_HUMAN, FairHuman, raidObjective, SLOW_HUMAN } from './fairHuman';
import { FieldAgent } from './fieldFight';
import { GeneratorPlayer } from './generatorPlaythrough';

// ------------------------------------------------------------------ the players

export type FieldPlayerName = 'district' | 'generator' | 'fieldAgent';
export type BossPlayerName = 'bossHuman' | 'bossAgent';
export type RaidPlayerName = 'fair' | 'slow';

interface Pilot {
  decide(s: GameState): Intent;
  notice?(events: readonly SimEvent[]): void;
}

/** The player each field mission's own evidence test uses first, then the others (retries only). */
function fieldPlayers(district: string): FieldPlayerName[] {
  if (district === FINALE_MISSION_ID) return ['fieldAgent', 'district', 'generator'];
  if (['oshodi', 'mushin', 'fadeyiSomolu'].includes(district)) return ['district', 'generator', 'fieldAgent'];
  return ['generator', 'district', 'fieldAgent'];
}
/**
 * `BossHuman` (the fair, phone-like player) has no ledger-carry behaviour, so it cannot play Lagos Island's evidence run
 * (docs/BOSS_ACCEPTANCE_FU2.md, F7): the generator-strategy agent leads there.
 */
function bossPlayers(district: string): BossPlayerName[] {
  return district === 'lagosIsland' ? ['bossAgent', 'bossHuman'] : ['bossHuman', 'bossAgent'];
}
const RAID_PLAYERS: RaidPlayerName[] = ['fair', 'slow'];

function makePilot(name: FieldPlayerName | BossPlayerName, seed: number): Pilot {
  switch (name) {
    case 'district':
      return new DistrictHuman();
    case 'generator':
      return new GeneratorPlayer(seed);
    case 'fieldAgent':
      return new FieldAgent();
    case 'bossHuman':
      return new BossHuman();
    case 'bossAgent':
      return new BossAgent('generator');
  }
}

/** The raid player: `FairHuman` with the raid's objective (cargo, waves, exit), as `playRaidFight` drives it. */
function raidPilot(name: RaidPlayerName): Pilot {
  const human = new FairHuman({ ...(name === 'slow' ? SLOW_HUMAN : FAIR_HUMAN), approach: true });
  return {
    decide(s) {
      const { targets, goal } = raidObjective(s);
      return human.decide(s, targets, goal);
    },
  };
}

// ------------------------------------------------------------------ results

export interface RaidRun {
  raidId: RaidId;
  player: RaidPlayerName;
  result: string;
  failedBy: string | null;
  seconds: number;
  livesUsed: number;
  /** The raid briefing was up (the raid held) before it was played: every door raid; false for the standalone one. */
  briefed: boolean;
}

export interface Attempt {
  player: FieldPlayerName | BossPlayerName | RaidPlayerName;
  seed: number;
  result: string;
  seconds: number;
  livesUsed: number;
  /** Enemies this attempt's generator blasts eliminated (field, boss and raid). */
  blastEliminations: number;
  eliminations: number;
  stars: number;
  /** Door raids (and the standalone raid) played during the attempt. */
  raids: RaidRun[];
}

export interface MissionRow {
  index: number;
  id: string;
  kind: 'field' | 'raid' | 'boss';
  limitSec: number;
  won: boolean;
  /** Finished with a stated result instead of being played (`ChainOptions.play`). */
  simulated: boolean;
  attempts: Attempt[];
  stars: number;
  partsAfter: number;
}

export interface ChainOptions {
  level: CampaignLevel;
  seed: number;
  /** Attempts per mission before the chain stops (default 6: three by the first player, then the others). */
  attempts?: number;
  /** 1-based mission range; `from` > 1 needs `store` to hold the save the earlier range wrote. */
  from?: number;
  to?: number;
  store?: MapStore;
  /** Spend Generator Parts in the Workshop as they come (default off: the missions are proven without upgrades). */
  upgrades?: boolean;
  onRow?: (row: MissionRow) => void;
  /**
   * Which missions are played (default: every one). A mission this returns false for is started through the real flow
   * and then finished with a stated win through the controller's public result entry points (the bounded test only; the
   * chain script never uses it). Its row says `simulated`.
   */
  play?: (def: SectionMissionDef) => boolean;
  /** Called with the store slice as soon as a mission reported (before the reload), and the save text written. */
  onResult?: (def: SectionMissionDef, ui: CampaignUi, saved: string) => void;
}

export interface ChainResult {
  level: CampaignLevel;
  seed: number;
  from: number;
  to: number;
  rows: MissionRow[];
  /** Every mission of the range was won. */
  complete: boolean;
  completedMissions: number;
  campaignCompleted: boolean;
  parts: number;
  rewards: number;
  sectionRewards: number;
  /** Broken progression, save or reward rules (must be empty; a scripted loss is not one). */
  problems: string[];
}

export class MapStore implements KeyValueStore {
  constructor(readonly data = new Map<string, string>()) {}
  getItem = (k: string): string | null => this.data.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.data.set(k, v);
  removeItem = (k: string): void => void this.data.delete(k);
}

// ------------------------------------------------------------------ the chain

const MAX_RAID_TRIES = 4;
const NOW = 5_000;

export function chainMissions(): SectionMissionDef[] {
  return allSectionMissions();
}

export function limitSecOf(def: SectionMissionDef): number {
  if (def.format === 'field') return getFieldMission(def.missionRef).timeLimitSec;
  if (def.format === 'raid') return RAID_DEFS[def.missionRef as RaidId].timeLimitSec;
  return MISSION_DEFS[def.missionRef as MissionId].timeLimitSec;
}

export function runChain(o: ChainOptions): ChainResult {
  const attemptsMax = o.attempts ?? 6;
  const missions = chainMissions();
  const from = o.from ?? 1;
  const to = o.to ?? missions.length;
  const store = o.store ?? new MapStore();
  const problems: string[] = [];
  const check = (ok: boolean, what: string): void => {
    if (!ok) problems.push(what);
  };

  useGameStore.setState({
    campaign: null,
    menu: MENU_HOME,
    screen: 'title',
    hud: null,
    paused: false,
    settings: { ...DEFAULT_GAME_SETTINGS },
  });

  let pilot: Pilot | null = null;
  let raidPlayer: RaidPlayerName = 'fair';
  let attempt: Attempt | null = null;
  let campaignSeed = 0;
  let raidTries = 0;
  let briefed = false;

  const renderer = {
    loadGame() {},
    handleEvents(events: readonly SimEvent[]) {
      pilot?.notice?.(events);
      if (!attempt) return;
      // one entry per enemy put down this tick: a campaign enemy reports `campaignDefeated`, a one-hit boss crew seat
      // only `playerEliminated`; true = by a blast
      const down = new Map<number, boolean>();
      for (const e of events) {
        if (e.type === 'campaignDefeated' && e.byId === 0 && e.victimId !== 0)
          down.set(e.victimId, e.source === 'blast');
        else if (
          e.type === 'playerEliminated' &&
          e.creditId === 0 &&
          e.playerId !== 0 &&
          !down.has(e.playerId)
        )
          down.set(e.playerId, e.cause.kind === 'flame');
      }
      attempt.eliminations += down.size;
      attempt.blastEliminations += [...down.values()].filter(Boolean).length;
    },
    render() {},
    pickEntry: () => null,
    setQuality() {},
  } as unknown as RendererPort;
  const input: InputPort = {
    navMode: false,
    pollDevices() {},
    buildIntent: () => {
      const s = match.state;
      return s && pilot && s.match.phase === 'playing' ? pilot.decide(s) : {};
    },
    clear() {},
  };
  const match = new MatchController({ renderer, input, botFactory: createBot });

  // the app's host, watched: which raid is played and how it ends (the campaign still receives the real outcome)
  let fieldPilot: Pilot | null = null;
  const host: MissionHost = {
    startMission: (options, meta) => match.startMission(options, meta),
    stop: () => match.stop(),
    playRaid: (options, meta) => {
      if (!match.isRaid) fieldPilot = pilot;
      raidTries++;
      const player = RAID_PLAYERS[raidTries > 2 ? 1 : RAID_PLAYERS.indexOf(raidPlayer)]!;
      pilot = raidPilot(player);
      briefed = false;
      match.playRaid(options, {
        ...meta,
        onEnd: (outcome) => {
          attempt?.raids.push({
            raidId: meta.raidId,
            player,
            result: outcome.result,
            failedBy: match.state?.raid?.outcome?.failedBy ?? null,
            seconds: outcome.seconds,
            livesUsed: outcome.livesUsed,
            briefed,
          });
          meta.onEnd(outcome);
        },
      });
    },
    resumeField: (resolve) => {
      pilot = fieldPilot;
      return match.resumeField(resolve);
    },
    current: () => match.current(),
    notice: () => {},
    holdBriefing: (held) => match.holdBriefing(held),
  };

  const newController = (): CampaignController => {
    const c = new CampaignController({ store, host, now: () => NOW, seed: () => campaignSeed });
    c.load();
    return c;
  };
  let campaign = newController();
  const ui = () => useGameStore.getState().campaign!;

  if (from === 1) {
    check(store.getItem(CAMPAIGN_SAVE_KEY) === null, 'the chain did not start from an empty save');
    campaign.startNew(o.level);
    campaign.storyDone();
  } else check(ui().save.campaignLevel === o.level, 'the resumed save is at another level');

  let t = 0;
  const play = (): void => {
    // a hard cap far beyond the longest clock (field + raids): a hang is reported, never waited out
    for (let i = 0; i < 60 * 60 * 40; i++) {
      if (ui().raidBrief) {
        briefed = true;
        campaign.startRaidFromBrief();
      }
      if (!ui().active) return;
      // a raid the scripted player keeps failing: leave the field mission (counted as a loss)
      if (raidTries > MAX_RAID_TRIES) {
        campaign.toMap();
        return;
      }
      t += 1000 / 60;
      match.frame(t);
    }
    problems.push(`${ui().active?.sectionMissionId ?? ui().active?.missionId}: the mission never ended`);
    campaign.toMap();
  };

  const rows: MissionRow[] = [];
  for (let index = from; index <= to; index++) {
    const def = missions[index - 1]!;
    const sec = sectionOfMission(def.id)!;
    const district = sec.districtId;
    const next = missions[index];
    const save = ui().save;
    check(nextMission(save)?.missionId === def.id, `${def.id}: "Continue" does not point at it`);
    check(missionStatus(save, def.id) === 'available', `${def.id}: not available in order`);
    if (next) {
      check(missionStatus(save, next.id) === 'locked', `${next.id}: open before ${def.id} is cleared`);
      if (next.format !== 'boss') {
        check(!campaign.startSectionMission(next.id), `${next.id}: could be started while locked`);
        campaign.dismissNotice();
      }
    }

    const players: readonly string[] =
      def.format === 'field'
        ? fieldPlayers(district)
        : def.format === 'boss'
          ? bossPlayers(district)
          : RAID_PLAYERS;
    const row: MissionRow = {
      index,
      id: def.id,
      kind: def.format,
      limitSec: limitSecOf(def),
      won: false,
      simulated: o.play ? !o.play(def) : false,
      attempts: [],
      stars: 0,
      partsAfter: 0,
    };
    for (let n = 0; n < attemptsMax && !row.won; n++) {
      const who = players[Math.min(players.length - 1, Math.floor(n / 3))]!;
      campaignSeed = o.seed * 1000 + index * 37 + n;
      attempt = {
        player: who as Attempt['player'],
        seed: campaignSeed,
        result: 'abandoned',
        seconds: 0,
        livesUsed: 0,
        blastEliminations: 0,
        eliminations: 0,
        stars: 0,
        raids: [],
      };
      raidTries = 0;
      fieldPilot = null;
      if (def.format === 'raid') raidPlayer = who as RaidPlayerName;
      else {
        raidPlayer = 'fair';
        pilot = makePilot(who as FieldPlayerName | BossPlayerName, campaignSeed);
      }
      let started: boolean;
      if (def.format === 'boss') {
        campaign.beginBriefing(district);
        campaign.startFromBriefing();
        if (!ui().active) campaign.bossIntroDone();
        started = ui().active !== null;
      } else started = campaign.openBrief(def.id) && campaign.startBriefed();
      if (!started) {
        problems.push(`${def.id}: could not be started (${ui().notice ?? 'no notice'})`);
        break;
      }
      if (row.simulated) stateWin(campaign, def);
      else play();
      const view = ui();
      const outcome = view.result?.outcome ?? view.sectionResult?.outcome ?? null;
      if (outcome) {
        attempt.result = outcome.result;
        attempt.seconds = outcome.seconds;
        attempt.stars = outcome.stars;
        attempt.livesUsed = outcome.livesUsed;
        row.won = outcome.result === 'won' || outcome.result === 'completed';
      }
      if (def.format === 'field')
        for (const r of attempt.raids) check(r.briefed, `${def.id}: the ${r.raidId} raid started unbriefed`);
      row.attempts.push(attempt);
      pilot = null;
      attempt = null;
      o.onResult?.(def, view, store.getItem(CAMPAIGN_SAVE_KEY) ?? '');

      // save -> reload -> repair -> compare, then go on with the reloaded controller
      const before = ui().save;
      const text = store.getItem(CAMPAIGN_SAVE_KEY);
      check(text !== null, `${def.id}: nothing was saved`);
      const raw: unknown = JSON.parse(text ?? 'null');
      check(same(raw, before), `${def.id}: the stored save differs from the one in play`);
      check(same(repairSave(raw), before), `${def.id}: repair changes a freshly written save`);
      check(same(loadSave(store), before), `${def.id}: loading the save changes it`);
      campaign = newController();
      check(same(ui().save, before), `${def.id}: a fresh controller loads a different save`);
    }

    const after = ui().save;
    row.stars = bestStarsOf(after, def.id);
    row.partsAfter = partsEarned(after);
    rows.push(row);
    o.onRow?.(row);
    if (!row.won) break;

    check(missionStatus(after, def.id) === 'cleared', `${def.id}: won but not cleared`);
    check(row.stars >= 1, `${def.id}: won with no stars`);
    if (next) check(missionStatus(after, next.id) === 'available', `${next.id}: not opened by ${def.id}`);
    if (def.reward) {
      const paid = def.format === 'boss' ? after.rewards : after.sectionRewards;
      check(paid.includes(def.reward.id), `${def.id}: its reward ${def.reward.id} was not paid`);
    }
    if (o.upgrades) for (const kind of UPGRADE_KINDS) campaign.buyUpgrade(kind);
    // the story beats between chapters, as the map plays them
    if (def.id === 'lekki.boss') {
      campaign.continue();
      check(ui().story === 'interim', 'the interim beat after Lekki is not played');
      campaign.storyDone();
      check(ui().save.interimSeen === true, 'the interim beat is not recorded');
    }
    if (def.id === `${FINALE_MISSION_ID}.boss`) {
      campaign.playStory('finale');
      campaign.storyDone();
      check(ui().save.completed, 'the campaign is not completed after the finale');
    }
  }

  const final = ui().save;
  const completedMissions = missions.filter((m) => missionStatus(final, m.id) === 'cleared').length;
  const expectedParts = missions.reduce((sum, m) => sum + partsForStars(bestStarsOf(final, m.id)), 0);
  check(
    partsEarned(final) === expectedParts,
    `Parts ${partsEarned(final)} differ from the table ${expectedParts}`,
  );
  const complete = rows.length === to - from + 1 && rows.every((r) => r.won);
  if (complete && to === missions.length) checkFinal(final, missions, check);
  match.stop();
  return {
    level: o.level,
    seed: o.seed,
    from,
    to,
    rows,
    complete,
    completedMissions,
    campaignCompleted: final.completed,
    parts: partsEarned(final),
    rewards: final.rewards.length,
    sectionRewards: final.sectionRewards.length,
    problems,
  };
}

/** A win handed to the running mission's public result entry point (`ChainOptions.play`). */
function stateWin(campaign: CampaignController, def: SectionMissionDef): void {
  const stats = { seconds: 60, livesUsed: 0, stars: 2 as const };
  if (def.format === 'raid') {
    campaign.finishRaidMission(def.id, {
      ...stats,
      raidId: def.missionRef as RaidId,
      result: 'completed',
      optionalRoomsOpened: 0,
      optionalRoomsTotal: 0,
      cargoDestroyed: 3,
      cargoTotal: 3,
      hpLeft: 3,
    });
    return;
  }
  campaign.finishMission({
    ...stats,
    result: 'won',
    missionId: (def.format === 'boss' ? def.missionRef : sectionOfMission(def.id)!.districtId) as MissionId,
    modifiers: [],
    phasesCleared: 3,
    defeat: def.format === 'boss' ? 'eliminated' : null,
    creditedKills: 0,
    ...(def.format === 'field' ? { sectionMissionId: def.missionRef } : {}),
  });
}

/** The finished campaign: 21 cleared, every section, every mission's reward exactly once. */
function checkFinal(
  save: CampaignSave,
  missions: SectionMissionDef[],
  check: (ok: boolean, what: string) => void,
): void {
  check(missions.length === 21, `the campaign has ${missions.length} missions, not 21`);
  check(
    missions.every((m) => missionStatus(save, m.id) === 'cleared'),
    'not every mission is cleared',
  );
  check(
    allSections().every((s) => save.sections[s.id]?.status === 'cleared'),
    'not every section is cleared',
  );
  const bosses = missions.filter((m) => m.format === 'boss').map((m) => m.reward!.id);
  const others = missions.filter((m) => m.format !== 'boss' && m.reward).map((m) => m.reward!.id);
  check(same([...save.rewards].sort(), bosses.sort()), 'boss rewards differ from the tables');
  check(same([...save.sectionRewards].sort(), others.sort()), 'section rewards differ from the tables');
  check(save.completed, 'the campaign is not marked completed');
}

/** Structural equality, key order ignored. */
function same(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}
function stable(v: unknown): string {
  return JSON.stringify(v, (_key, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)))
      : x,
  );
}
