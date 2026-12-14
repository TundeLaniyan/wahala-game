/**
 * Experimental generator arsenal runtime (data/arsenal.ts). The app switches a seat's configuration between ticks in a LOCAL
 * match, like the combat test lab; the simulation itself never decides to. Online matches, the campaign, raids and tutorials
 * are refused here, so a seat there can never lay anything but the standard generator.
 */
import { RUMBLE_MODES } from '../modes';
import { ARSENAL_KINDS } from '../data/arsenal';
import type { ArsenalKind } from '../data/arsenal';
import type { GameConfig } from '../config';
import type { GameState, Generator } from '../types';

/** May this match use arsenal configurations? Local matches only: never a campaign mission, a raid or a tutorial arena. */
export function arsenalAllowed(state: Pick<GameState, 'settings' | 'mission' | 'raid'>): boolean {
  return (
    !state.mission &&
    !state.raid &&
    (state.settings.game === 'classic' || RUMBLE_MODES.includes(state.settings.game))
  );
}

/** Sets the configuration a seat lays from now on (`standard` clears it). Returns false and changes nothing when refused. */
export function setSeatArsenal(state: GameState, playerId: number, kind: ArsenalKind): boolean {
  if (!arsenalAllowed(state) || !ARSENAL_KINDS.includes(kind)) return false;
  const p = state.players.find((q) => q.id === playerId);
  if (!p) return false;
  if (kind === 'standard') delete p.arsenal;
  else p.arsenal = kind;
  return true;
}

/** The whole timed fuse of a generator (ticks): its own when it was laid by an arsenal seat, else the config's. */
export const generatorFuseTotal = (
  g: Pick<Generator, 'fuseTotal'>,
  cfg: Pick<GameConfig['generator'], 'fuseTicks'>,
): number => g.fuseTotal ?? cfg.fuseTicks;
