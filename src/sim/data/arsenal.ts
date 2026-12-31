/**
 * EXPERIMENTAL GENERATOR ARSENAL (docs/CAREER_ARSENAL_STAGE_A.md, decisions CA1-CA6). Three generator configurations a
 * seat may lay in a LOCAL match, so the founder can compare them. They are test alternatives, not unlocks and not part of
 * any competitive ruleset: `Player.arsenal` is set only by the app, between ticks, in a local match (`arsenalAllowed`,
 * systems/arsenal.ts); a match without it (every online match, the campaign, raids, tutorials) is byte-identical.
 *
 * Each configuration is a pure delta on the existing rules, applied when the generator is LAID (the generator then carries
 * its own range and fuse, as it always did): nothing here changes collision, the blast shape, Kill Switch / flame
 * chaining, sudden death or the warnings. No numbers are hidden in code: the deltas below are the whole definition.
 */
import type { GameConfig } from '../config';

export type ArsenalKind = 'standard' | 'quickFuse' | 'wideArea';

export const ARSENAL_KINDS: readonly ArsenalKind[] = ['standard', 'quickFuse', 'wideArea'];

export interface ArsenalSpec {
  id: ArsenalKind;
  name: string;
  /** Multiplies the timed fuse (`config.generator.fuseTicks`). 1 = the baseline. Remote generators keep their failsafe. */
  fuseScale: number;
  /** Added to the seat's blast range when laid, then clamped to 1 .. `config.generator.maxRange`. */
  rangeDelta: number;
  /** At most this many of the seat's generators may be down at once (the balancing limitation); null = the seat's own capacity. */
  maxActive: number | null;
}

export const ARSENAL: Readonly<Record<ArsenalKind, ArsenalSpec>> = {
  standard: { id: 'standard', name: 'Standard Generator', fuseScale: 1, rangeDelta: 0, maxActive: null },
  quickFuse: {
    id: 'quickFuse',
    name: 'Quick-Fuse Generator',
    fuseScale: 0.6,
    rangeDelta: -1,
    maxActive: null,
  },
  wideArea: { id: 'wideArea', name: 'Wide-Area Generator', fuseScale: 4 / 3, rangeDelta: 1, maxActive: 2 },
};

export const isArsenalKind = (v: unknown): v is ArsenalKind =>
  typeof v === 'string' && (ARSENAL_KINDS as readonly string[]).includes(v);

/** The spec a seat lays with (a seat with no `arsenal` lays the baseline). */
export const arsenalSpecOf = (p: { arsenal?: ArsenalKind }): ArsenalSpec => ARSENAL[p.arsenal ?? 'standard'];

/** The timed fuse (ticks) of a generator laid by this seat. */
export const arsenalFuseTicks = (
  spec: ArsenalSpec,
  cfg: Pick<GameConfig['generator'], 'fuseTicks'>,
): number => Math.max(1, Math.round(cfg.fuseTicks * spec.fuseScale));

/** The blast range of a generator laid with this spec from a base range (never below 1, never above the config cap). */
export const arsenalRange = (
  spec: ArsenalSpec,
  base: number,
  cfg: Pick<GameConfig['generator'], 'maxRange'>,
): number => (spec.id === 'standard' ? base : Math.max(1, Math.min(cfg.maxRange, base + spec.rangeDelta)));
