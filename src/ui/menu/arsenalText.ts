/**
 * What the screens say about each experimental generator configuration, derived from the simulation's own data
 * (`ARSENAL`, `DEFAULT_CONFIG`), so the text can never promise a number the game does not play. Pure: unit-tested.
 */
import { ARSENAL, ARSENAL_KINDS, DEFAULT_CONFIG, TICK_RATE, arsenalFuseTicks } from '../../sim';
import type { ArsenalKind } from '../../sim';

const secs = (ticks: number): string => `${Math.round((ticks / TICK_RATE) * 10) / 10}`;
const tiles = (n: number): string => `${Math.abs(n)} tile${Math.abs(n) === 1 ? '' : 's'}`;

export interface ArsenalInfo {
  id: ArsenalKind;
  name: string;
  /** "Fuse 1.8 s · range 1 tile less · any number down" */
  summary: string;
  fuseSeconds: string;
  /** In plain words, against the standard generator. */
  advantages: string[];
  disadvantages: string[];
}

export function arsenalInfo(id: ArsenalKind): ArsenalInfo {
  const spec = ARSENAL[id];
  const g = DEFAULT_CONFIG.generator;
  const fuse = secs(arsenalFuseTicks(spec, g));
  const range =
    spec.rangeDelta === 0
      ? 'standard range'
      : `range ${tiles(spec.rangeDelta)} ${spec.rangeDelta < 0 ? 'less' : 'more'}`;
  const limit = spec.maxActive === null ? null : `only ${spec.maxActive} down at a time`;
  const base: Pick<ArsenalInfo, 'id' | 'name' | 'fuseSeconds'> = { id, name: spec.name, fuseSeconds: fuse };
  const summary = ['Fuse ' + fuse + ' s', range, limit].filter(Boolean).join(' · ');
  switch (id) {
    case 'standard':
      return {
        ...base,
        summary,
        advantages: ['The baseline: the generator every public match uses'],
        disadvantages: [],
      };
    case 'quickFuse':
      return {
        ...base,
        summary,
        advantages: [
          `Blows ${secs(g.fuseTicks - arsenalFuseTicks(spec, g))} s sooner: a rival has less time to run, kick or disarm it`,
          'Sets off chain reactions faster',
        ],
        disadvantages: [
          `Blast reaches ${tiles(spec.rangeDelta)} less: you have to be close, and it is easy to dodge sideways`,
          `You also have only ${fuse} s to get clear of your own blast`,
        ],
      };
    case 'wideArea':
      return {
        ...base,
        summary,
        advantages: [`Blast reaches ${tiles(spec.rangeDelta)} further: covers corridors and crossings`],
        disadvantages: [
          `Slow fuse (${fuse} s): rivals have time to run, kick it away or disarm it`,
          `Only ${spec.maxActive} down at a time, even with spare sockets`,
        ],
      };
  }
}

export const ARSENAL_INFOS: readonly ArsenalInfo[] = ARSENAL_KINDS.map(arsenalInfo);

/** One-line comparison used by the pause menu and the HUD chip. */
export const arsenalShort = (id: ArsenalKind): string => {
  const i = arsenalInfo(id);
  return `${i.name.replace(' Generator', '')} · ${i.fuseSeconds} s`;
};
