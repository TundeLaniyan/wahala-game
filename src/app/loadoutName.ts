/**
 * The one cleaning rule of a loadout's display name, shared by the game (`app/loadouts.ts`) and the player platform
 * (`player-platform/src/loadouts/service.ts`), which never trusts the client's copy. Pure, no imports.
 */
export const LOADOUT_NAME_MAX = 16;

export const defaultLoadoutName = (slot: number): string => `Loadout ${slot + 1}`;

/** A display name: control characters removed, spaces collapsed and trimmed, at most 16 characters; empty = the default. */
export function cleanLoadoutName(raw: unknown, slot: number): string {
  const text = typeof raw === 'string' ? raw : '';
  const cleaned = text
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim();
  const cut = Array.from(cleaned).slice(0, LOADOUT_NAME_MAX).join('').trim();
  return cut === '' ? defaultLoadoutName(slot) : cut;
}
