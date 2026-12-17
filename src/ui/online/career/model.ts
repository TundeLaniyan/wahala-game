/** Plain-text models of the career views: what the panels say, kept apart from the markup so it is unit-tested. */
import type {
  CareerBanner,
  CareerNextUnlock,
  CareerProgress,
  CareerSummary,
  CareerView,
} from '../../../online/platform/types';

export const pct = (p: CareerProgress): number => Math.max(0, Math.min(100, Math.round(p.fraction * 100)));

/** "Level 7 · 120 / 250 XP" (or "Level 20 · MAX"). */
export function levelLine(p: CareerProgress): string {
  return p.maxed ? `Level ${p.level} · MAX` : `Level ${p.level} · ${p.xpIntoLevel} / ${p.xpForNext} XP`;
}

/** The next milestone in words: what unlocks and how far away it is. Null when everything is unlocked. */
export function nextMilestone(n: CareerNextUnlock | null): string | null {
  if (!n) return null;
  const lv = n.levelsAway === 1 ? 'next level' : `${n.levelsAway} levels away`;
  return `Next unlock: ${n.name} at Level ${n.level} (${lv}, ${n.xpAway} XP to go)`;
}

/** What one match paid, in one line for the history list. */
export function recentLine(s: CareerSummary): { text: string; xp: string | null } {
  if (!s.eligible) return { text: s.message || 'No career XP', xp: null };
  const how = s.won ? 'Win' : 'Played';
  const cut = s.reductions.length > 0 ? ' (reduced)' : '';
  return { text: `${how}${cut}`, xp: `+${s.xpAwarded} XP` };
}

/** What the player is told about the daily limit: only when it matters. */
export function dailyNote(t: CareerView['today']): string | null {
  if (t.rate === 'full') return null;
  return t.rate === 'reduced'
    ? `Today's matches pay half XP (after ${t.fullUntil} matches in 24 hours).`
    : `Today's matches pay a small amount of XP (after ${t.reducedUntil} matches in 24 hours).`;
}

export const ownedBanners = (c: CareerView): CareerBanner[] => c.banners.filter((b) => b.owned);

/** The guest warning: a guest career is real and kept on the server, but only THIS device (and server address) can reach it. */
export const GUEST_CAREER_NOTE =
  'Guest progress is saved on the server, but only this browser can reach it. Clearing browser data, switching device, or a changed test address (the beta tunnel) means a new guest and no way back to this one. Sign in with an account to keep it.';
