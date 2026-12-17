/**
 * The Career screens (Stage B) rendered to static HTML: the level line and progress bar, the player card with the equipped banner,
 * owned / locked / equipped banners, the next unlock, honest "no XP" messages (practice, test), the unlock notice, the guest
 * warning, and the CAREER tab of the platform panel. Plus the plain-text models.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  CareerBanner,
  CareerProgress,
  CareerSummary,
  CareerView,
} from '../../src/online/platform/types';
import { CareerPanel } from '../../src/ui/online/career/CareerPanel';
import { CareerResult } from '../../src/ui/online/career/CareerResult';
import { BannerArt, PlayerCard } from '../../src/ui/online/career/banners';
import { dailyNote, levelLine, nextMilestone, pct, recentLine } from '../../src/ui/online/career/model';
import { careerPollDelays } from '../../src/ui/online/career/poll';

vi.mock('../../src/app/session', () => ({
  commands: new Proxy({}, { get: () => () => undefined }),
  liveMatch: () => null,
}));

const html = (el: ReactElement): string => renderToStaticMarkup(el);
const noop = () => undefined;

const progress = (over: Partial<CareerProgress> = {}): CareerProgress => ({
  level: 3,
  maxed: false,
  xpIntoLevel: 40,
  xpForNext: 125,
  xpToNext: 85,
  fraction: 0.32,
  ...over,
});
const banners = (over: Partial<CareerBanner>[] = []): CareerBanner[] =>
  [
    {
      id: 'banner_danfo_stripe',
      name: 'Danfo Stripe',
      description: 'Yellow bus livery.',
      levelRequired: 3,
      owned: true,
      equipped: false,
      grantedAt: 'x',
    },
    {
      id: 'banner_eko_nights',
      name: 'Eko Night Lights',
      description: 'Lagos after dark.',
      levelRequired: 5,
      owned: false,
      equipped: false,
      grantedAt: null,
    },
  ].map((b, i) => ({ ...b, ...(over[i] ?? {}) }));
const career = (over: Partial<CareerView> = {}): CareerView => ({
  rulesVersion: 'career-beta-1',
  enabled: true,
  xp: 240,
  level: 3,
  maxLevel: 20,
  progress: progress(),
  banners: banners(),
  equippedBanner: null,
  nextUnlock: { id: 'banner_eko_nights', name: 'Eko Night Lights', level: 5, levelsAway: 2, xpAway: 235 },
  recent: [],
  today: { awardedMatches: 2, rate: 'full', fullUntil: 20, reducedUntil: 40 },
  ...over,
});
const summary = (over: Partial<CareerSummary> = {}): CareerSummary => ({
  matchId: 'room-1',
  source: 'public',
  eligible: true,
  reason: 'awarded',
  message: '',
  xpAwarded: 100,
  participationXp: 50,
  winBonusXp: 50,
  won: true,
  reductions: [],
  xpAfter: 240,
  levelBefore: 2,
  levelAfter: 3,
  leveledUp: true,
  unlocked: [],
  at: 'x',
  progress: progress(),
  nextUnlock: career().nextUnlock,
  ...over,
});
const me = (kind: 'guest' | 'registered' = 'registered') =>
  ({ id: 'p', displayName: 'Ada <b>', kind, friendCode: 'K7M3QXAB' }) as never;

describe('career text models', () => {
  it('level line, percent, next milestone, recent rows and the daily note', () => {
    expect(levelLine(progress())).toBe('Level 3 · 40 / 125 XP');
    expect(levelLine(progress({ level: 20, maxed: true }))).toBe('Level 20 · MAX');
    expect(pct(progress({ fraction: 1.7 }))).toBe(100);
    expect(pct(progress({ fraction: -1 }))).toBe(0);
    expect(nextMilestone(career().nextUnlock)).toMatch(
      /Eko Night Lights at Level 5 \(2 levels away, 235 XP to go\)/,
    );
    expect(nextMilestone({ id: 'x', name: 'X', level: 4, levelsAway: 1, xpAway: 5 })).toMatch(/next level/);
    expect(nextMilestone(null)).toBeNull();
    expect(recentLine(summary())).toEqual({ text: 'Win', xp: '+100 XP' });
    expect(recentLine(summary({ won: false, reductions: ['daily'] }))).toEqual({
      text: 'Played (reduced)',
      xp: '+100 XP',
    });
    expect(recentLine(summary({ eligible: false, message: 'PRACTICE MATCH' }))).toEqual({
      text: 'PRACTICE MATCH',
      xp: null,
    });
    expect(dailyNote({ awardedMatches: 3, rate: 'full', fullUntil: 20, reducedUntil: 40 })).toBeNull();
    expect(dailyNote({ awardedMatches: 25, rate: 'reduced', fullUntil: 20, reducedUntil: 40 })).toMatch(
      /half XP/,
    );
    expect(dailyNote({ awardedMatches: 45, rate: 'tail', fullUntil: 20, reducedUntil: 40 })).toMatch(
      /small amount/,
    );
    expect(careerPollDelays().reduce((a, b) => a + b, 0)).toBeGreaterThan(20000);
  });
});

describe('banner art and the player card', () => {
  it('each banner is its own inline SVG; an unknown id draws the plain card; names are text', () => {
    const a = html(createElement(BannerArt, { id: 'banner_danfo_stripe' }));
    const b = html(createElement(BannerArt, { id: 'banner_eko_nights' }));
    expect(a).toContain('<svg');
    expect(b).toContain('<svg');
    expect(a).not.toBe(b);
    expect(html(createElement(BannerArt, { id: 'nope' }))).toContain('<svg');
    const card = html(
      createElement(PlayerCard, {
        name: 'Ada <b>',
        level: 5,
        bannerId: 'banner_eko_nights',
        caption: 'Career',
      }),
    );
    expect(card).toContain('Ada &lt;b&gt;');
    expect(card).not.toContain('Ada <b>');
    expect(card).toMatch(/5/);
  });
});

describe('career tab', () => {
  it('loading, then the level, progress bar, next unlock, banners (owned vs locked) and the rules note', () => {
    expect(
      html(createElement(CareerPanel, { me: me(), career: null, busy: false, onEquip: noop })),
    ).toContain('cr-loading');
    const out = html(createElement(CareerPanel, { me: me(), career: career(), busy: false, onEquip: noop }));
    expect(out).toContain('Level 3 · 40 / 125 XP');
    expect(out).toContain('role="progressbar"');
    expect(out).toContain('data-testid="cr-next-unlock"');
    expect(out).toMatch(/Eko Night Lights at Level 5/);
    expect(out).toMatch(/data-id="banner_danfo_stripe" data-owned="true"/);
    expect(out).toMatch(/data-id="banner_eko_nights" data-owned="false"/);
    expect(out).toContain('LOCKED · LEVEL 5');
    expect(out).toContain('data-testid="cr-equip"'); // the owned one can be equipped
    expect(out.match(/data-testid="cr-equip"/g)).toHaveLength(1); // the locked one cannot
    expect(out).toContain('cr-locked-note');
    expect(out).toContain('career-beta-1');
    expect(out).toContain('data-testid="cr-recent-empty"');
  });

  it('an equipped banner shows on the card and offers Remove; everything unlocked says so', () => {
    const c = career({
      equippedBanner: 'banner_danfo_stripe',
      banners: banners([{ equipped: true }, { owned: true }]),
      nextUnlock: null,
    });
    const out = html(createElement(CareerPanel, { me: me(), career: c, busy: false, onEquip: noop }));
    expect(out).toContain('data-testid="cr-unequip"');
    expect(out).toMatch(/Every banner unlocked/);
    expect(out).toContain('data-equipped="true"');
  });

  it('a guest is told the progress is tied to this browser; a registered player is not', () => {
    const g = html(
      createElement(CareerPanel, { me: me('guest'), career: career(), busy: false, onEquip: noop }),
    );
    expect(g).toContain('data-testid="cr-guest-note"');
    expect(g).toMatch(/only this browser/);
    const r = html(createElement(CareerPanel, { me: me(), career: career(), busy: false, onEquip: noop }));
    expect(r).not.toContain('data-testid="cr-guest-note"');
  });

  it('recent matches, the reduced-rate note and a switched-off server are said plainly', () => {
    const out = html(
      createElement(CareerPanel, {
        me: me(),
        career: career({
          enabled: false,
          recent: [
            summary(),
            summary({
              matchId: 'b',
              eligible: false,
              message: 'PRACTICE MATCH — Career XP not awarded.',
              xpAwarded: 0,
            }),
          ],
          today: { awardedMatches: 22, rate: 'reduced', fullUntil: 20, reducedUntil: 40 },
        }),
        busy: false,
        onEquip: noop,
      }),
    );
    expect(out).toContain('+100 XP');
    expect(out).toContain('PRACTICE MATCH');
    expect(out).toContain('data-testid="cr-daily-note"');
    expect(out).toContain('data-testid="cr-off"');
  });
});

const result = (state: Parameters<typeof CareerResult>[0]['state'], over = {}) =>
  html(
    createElement(CareerResult, {
      state,
      name: 'Ada',
      guest: false,
      equippedBanner: null,
      busy: false,
      onEquip: noop,
      ...over,
    }),
  );

describe('post-match career panel', () => {
  it('waiting and not-available-yet say so and show no numbers', () => {
    const w = result({ kind: 'waiting' });
    expect(w).toContain('data-state="waiting"');
    expect(w).not.toContain('XP</');
    expect(result({ kind: 'unavailable' })).toContain('data-state="unavailable"');
  });

  it('a paid match: XP earned with its breakdown, level, progress, level-up and the next milestone', () => {
    const out = result({ kind: 'ready', summary: summary() });
    expect(out).toContain('data-state="paid"');
    expect(out).toContain('+100 XP');
    expect(out).toContain('50 for playing + 50 for the win');
    expect(out).toContain('data-testid="cr-level-up"');
    expect(out).toContain('Level 2 → 3');
    expect(out).toContain('role="progressbar"');
    expect(out).toContain('data-testid="cr-next-milestone"');
    expect(out).not.toContain('cr-unlocked');
  });

  it('a reduced-rate match says so; a loss pays only participation', () => {
    const out = result({
      kind: 'ready',
      summary: summary({ won: false, winBonusXp: 0, xpAwarded: 50, reductions: ['daily'], leveledUp: false }),
    });
    expect(out).toContain('+50 XP');
    expect(out).toContain('reduced rate');
    expect(out).not.toContain('for the win');
    expect(out).not.toContain('cr-level-up');
  });

  it('a newly unlocked banner is announced with an Equip button (and says Equipped once it is)', () => {
    const s = summary({ unlocked: [{ id: 'banner_danfo_stripe', name: 'Danfo Stripe' }] });
    const out = result({ kind: 'ready', summary: s });
    expect(out).toContain('NEW BANNER UNLOCKED');
    expect(out).toContain('Danfo Stripe');
    expect(out).toContain('data-testid="cr-equip-now"');
    expect(out).toContain('Equip now');
    const done = result({ kind: 'ready', summary: s }, { equippedBanner: 'banner_danfo_stripe' });
    expect(done).toContain('>Equipped<');
    expect(done).toMatch(/cr-equip-now[^>]*disabled/);
  });

  it('an ineligible match says exactly why and never shows XP, a level-up or a reward', () => {
    const msg = 'PRACTICE MATCH — Career XP not awarded. Career XP needs at least two real players.';
    const out = result({
      kind: 'ready',
      summary: summary({
        eligible: false,
        reason: 'practice_not_enough_humans',
        message: msg,
        xpAwarded: 0,
        won: false,
        leveledUp: false,
        levelAfter: 3,
        levelBefore: 3,
        participationXp: 0,
        winBonusXp: 0,
      }),
    });
    expect(out).toContain('data-state="none"');
    expect(out).toContain('PRACTICE MATCH — Career XP not awarded.');
    expect(out).not.toContain('data-testid="cr-xp"');
    expect(out).not.toContain('cr-level-up');
    expect(out).not.toContain('cr-unlocked');
  });

  it('a guest who earned XP is warned once; one who earned none is not nagged', () => {
    expect(result({ kind: 'ready', summary: summary() }, { guest: true })).toContain('cr-result-guest-note');
    expect(
      result({ kind: 'ready', summary: summary({ eligible: false, message: 'x' }) }, { guest: true }),
    ).not.toContain('cr-result-guest-note');
  });
});
