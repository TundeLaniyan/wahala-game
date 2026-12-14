/**
 * The experimental generator arsenal is OFF unless the page is opened for it (docs/CAREER_ARSENAL_STAGE_A.md, decision CA2):
 * `?arsenal` on the normal game, or the founder Test Lab (`?testlab=1`). A visitor of the public game never sees it, and
 * online City Rumble never reads it (an online match is built by the server and never passes through the local start).
 * Leaf module (no imports besides the Test Lab flag) so the session, the loadout screen and the pause menu share one answer.
 */
import { testLabActive } from '../testlab/params';

/** Parses the query (pure): `?arsenal` present and not an explicit off value. */
export function parseArsenalFlag(search: string): boolean {
  const v = new URLSearchParams(search).get('arsenal');
  if (v === null) return false;
  return !['0', 'false', 'off', 'no'].includes(v.trim().toLowerCase());
}

/** Is the experimental arsenal available in this page load? */
export function arsenalEnabled(): boolean {
  if (typeof location === 'undefined') return false;
  return parseArsenalFlag(location.search) || testLabActive();
}
