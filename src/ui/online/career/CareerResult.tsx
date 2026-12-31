/**
 * The post-match career panel (under the results table): what THIS match paid, the level and the progress to the next one, any
 * banner just unlocked (with an Equip button), and the next milestone. A match that paid nothing says so plainly and never shows a
 * reward; while the platform has not processed the match server's report yet it says that, never a guess.
 */
import type { ReactElement } from 'react';
import type { CareerSummary } from '../../../online/platform/types';
import { PlayerCard } from './banners';
import { GUEST_CAREER_NOTE, levelLine, nextMilestone, pct } from './model';
import { ProgressBar } from './CareerPanel';
import './career.css';

export type CareerResultState =
  { kind: 'waiting' } | { kind: 'unavailable' } | { kind: 'ready'; summary: CareerSummary };

export interface CareerResultProps {
  state: CareerResultState;
  name: string;
  guest: boolean;
  equippedBanner: string | null;
  busy: boolean;
  onEquip(bannerId: string): void;
}

export function CareerResult(p: CareerResultProps): ReactElement {
  if (p.state.kind === 'waiting')
    return (
      <section className="cr-result" data-testid="cr-result" data-state="waiting" aria-live="polite">
        <small className="mn-kicker">Career</small>
        <p className="ro-sub">Checking your career result...</p>
      </section>
    );
  if (p.state.kind === 'unavailable')
    return (
      <section className="cr-result" data-testid="cr-result" data-state="unavailable" aria-live="polite">
        <small className="mn-kicker">Career</small>
        <p className="ro-sub">
          Your career result is not available yet. It will show in your Career tab once the match is
          processed.
        </p>
      </section>
    );
  const s = p.state.summary;
  const next = nextMilestone(s.nextUnlock);
  const justUnlocked = s.unlocked[0] ?? null;
  const newLooks = s.unlockedLooks ?? [];
  return (
    <section
      className="cr-result"
      data-testid="cr-result"
      data-state={s.eligible ? 'paid' : 'none'}
      aria-live="polite"
    >
      <small className="mn-kicker">Career</small>
      <PlayerCard
        name={p.name}
        level={s.levelAfter}
        bannerId={p.equippedBanner}
        caption={p.guest ? 'Guest · Career' : 'Career'}
        testId="cr-result-card"
      />
      {s.eligible ? (
        <>
          <div className="cr-result-head">
            <span className="cr-result-xp" data-testid="cr-xp">
              +{s.xpAwarded} XP
            </span>
            <span className="ro-small" data-testid="cr-xp-breakdown">
              {s.participationXp} for playing{s.winBonusXp > 0 ? ` + ${s.winBonusXp} for the win` : ''}
              {s.reductions.length > 0 ? ' · reduced rate' : ''}
            </span>
          </div>
          <ProgressBar career={{ progress: s.progress }} />
          {s.leveledUp && (
            <p data-testid="cr-level-up" role="status">
              <b>LEVEL UP</b> · Level {s.levelBefore} → {s.levelAfter}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="cr-result-none" data-testid="cr-no-xp" role="status">
            {s.message}
          </p>
          <p className="ro-small" data-testid="cr-level-line">
            {levelLine(s.progress)} · progress unchanged ({pct(s.progress)}%)
          </p>
        </>
      )}
      {justUnlocked && (
        <div className="cr-toast" data-testid="cr-unlocked" role="status">
          <b>NEW BANNER UNLOCKED</b>
          <span>{justUnlocked.name}</span>
          <button
            type="button"
            className="mn-btn mn-primary"
            data-testid="cr-equip-now"
            disabled={p.busy || p.equippedBanner === justUnlocked.id}
            onClick={() => p.onEquip(justUnlocked.id)}
          >
            {p.equippedBanner === justUnlocked.id ? 'Equipped' : 'Equip now'}
          </button>
        </div>
      )}
      {newLooks.length > 0 && (
        <div className="cr-toast" data-testid="cr-unlocked-look" role="status">
          <b>NEW LOOK UNLOCKED</b>
          <span>{newLooks.map((l) => l.name).join(', ')} · equip it in Fighter &amp; Loadout</span>
        </div>
      )}
      {next && (
        <p className="cr-next" data-testid="cr-next-milestone">
          {next}
        </p>
      )}
      {p.guest && s.eligible && (
        <p className="cr-guest-note" data-testid="cr-result-guest-note">
          {GUEST_CAREER_NOTE}
        </p>
      )}
    </section>
  );
}
