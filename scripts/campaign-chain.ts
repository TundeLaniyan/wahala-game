// The whole campaign (21 missions) as one chain from an empty save through the app's controllers, raids played for real
// (scripts/lib/campaignChain.ts). Simulated players with ordinary intents; a scripted loss is retried and reported.
//   npm run campaign-chain -- [--level easy|normal|hard] [--seed N] [--attempts 6] [--upgrades]
//                             [--from 1 --to 21] [--resume save.json] [--save save.json] [--out dir | --no-out]
// A long run can be split: `--to 10 --save a.json`, then `--from 11 --resume a.json`. Results (JSON) go to
// docs/measurements/campaign-chain/. Exit code: 0 all won, 1 a progression / save defect, 2 a mission was not won.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CAMPAIGN_SAVE_KEY } from '../src/campaign';
import type { CampaignLevel } from '../src/sim';
import { MapStore, runChain } from './lib/campaignChain';
import type { MissionRow } from './lib/campaignChain';

const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const level = (flag('level') ?? 'normal') as CampaignLevel;
const seed = Number(flag('seed') ?? 1);
const from = Number(flag('from') ?? 1);
const to = Number(flag('to') ?? 21);
const store = new MapStore();
const resume = flag('resume');
if (resume) store.setItem(CAMPAIGN_SAVE_KEY, readFileSync(resume, 'utf8'));
if (from > 1 && !resume)
  throw new Error('--from needs --resume <save.json> (the save the earlier range wrote)');

const line = (r: MissionRow): string => {
  const last = r.attempts.at(-1)!;
  const gens = r.attempts.reduce((a, x) => a + x.blastEliminations, 0);
  const tries = r.attempts.map((a) => `${a.player}:${a.result}`).join(' ');
  const raids = r.attempts.flatMap((a) => a.raids.map((x) => `${x.raidId}:${x.result}`)).join(' ');
  return (
    `${String(r.index).padStart(2)} ${r.id.padEnd(24)} ${r.won ? 'WON ' : 'LOST'} attempts ${r.attempts.length}, ` +
    `${last.seconds} s / ${r.limitSec} s, deaths ${r.attempts.reduce((a, x) => a + x.livesUsed, 0)}, ` +
    `blast eliminations ${gens}, stars ${r.stars} | ${tries}${raids ? ` | raids ${raids}` : ''}`
  );
};

console.log(`campaign chain ${level} seed ${seed}, missions ${from}-${to}`);
const result = runChain({
  level,
  seed,
  from,
  to,
  store,
  attempts: Number(flag('attempts') ?? 6),
  upgrades: process.argv.includes('--upgrades'),
  onRow: (r) => console.log(line(r)),
});
console.log(
  `${result.completedMissions}/21 completed; campaign completed ${result.campaignCompleted}; Parts ${result.parts}; ` +
    `rewards ${result.rewards} boss + ${result.sectionRewards} section`,
);
for (const p of result.problems) console.log(`PROBLEM ${p}`);

const save = flag('save');
if (save) writeFileSync(save, store.getItem(CAMPAIGN_SAVE_KEY) ?? '');
if (!process.argv.includes('--no-out')) {
  const dir = flag('out') ?? 'docs/measurements/campaign-chain';
  mkdirSync(dir, { recursive: true });
  const part = from === 1 && to === 21 ? '' : `-${from}-${to}`;
  writeFileSync(
    `${dir}/${level}-seed${seed}${process.argv.includes('--upgrades') ? '-upgrades' : ''}${part}.json`,
    JSON.stringify(result, null, 1) + '\n',
  );
}
process.exit(result.problems.length > 0 ? 1 : result.complete ? 0 : 2);
