/**
 * The CAREER tab: level and XP, the player card, every banner (owned / locked, with what it takes), the next unlock, the last
 * matches and what they paid. Presentational: the state and the equip action come in as props. Everything shown was computed by the
 * platform from the match server's signed reports; nothing here is a number the client made up.
 */
import type { ReactElement } from 'react';
import type { CareerBanner, CareerView, MyProfile } from '../../../online/platform/types';
import { BannerArt, PlayerCard } from './banners';
import { GUEST_CAREER_NOTE, dailyNote, levelLine, nextMilestone, pct, recentLine } from './model';
import './career.css';

export interface CareerPanelProps {
  me: MyProfile;
  career: CareerView | null;
  busy: boolean;
  onEquip(bannerId: string | null): void;
}

export function ProgressBar({ career }: { career: Pick<CareerView, 'progress'> }): ReactElement {
  const p = career.progress;
  return (
    <div data-testid="cr-progress">
      <div
        className="cr-bar"
        role="progressbar"
        aria-label="Progress to the next level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct(p)}
      >
        <i style={{ width: `${pct(p)}%` }} />
      </div>
      <div className="cr-bar-line">
        <span data-testid="cr-level-line">{levelLine(p)}</span>
        <span>{p.maxed ? 'Top level' : `${p.xpToNext} XP to Level ${p.level + 1}`}</span>
      </div>
    </div>
  );
}

function BannerRow({
  b,
  busy,
  onEquip,
}: {
  b: CareerBanner;
  busy: boolean;
  onEquip(id: string | null): void;
}): ReactElement {
  return (
    <li
      className="cr-banner"
      data-testid="cr-banner"
      data-id={b.id}
      data-owned={b.owned}
      data-equipped={b.equipped}
    >
      <div className="cr-banner-art">
        <BannerArt id={b.id} />
        {!b.owned && <span className="cr-lock">LOCKED · LEVEL {b.levelRequired}</span>}
      </div>
      <span className="cr-banner-name">{b.name}</span>
      <small>{b.description}</small>
      {b.owned ? (
        b.equipped ? (
          <button
            type="button"
            className="mn-btn mn-secondary"
            data-testid="cr-unequip"
            disabled={busy}
            onClick={() => onEquip(null)}
          >
            Equipped · Remove
          </button>
        ) : (
          <button
            type="button"
            className="mn-btn mn-primary"
            data-testid="cr-equip"
            disabled={busy}
            onClick={() => onEquip(b.id)}
          >
            Equip
          </button>
        )
      ) : (
        <small data-testid="cr-locked-note">Reach Career Level {b.levelRequired} to unlock.</small>
      )}
    </li>
  );
}

export function CareerPanel(p: CareerPanelProps): ReactElement {
  const c = p.career;
  if (!c)
    return (
      <p className="ro-sub" data-testid="cr-loading" role="status">
        Loading your career...
      </p>
    );
  const next = nextMilestone(c.nextUnlock);
  const note = dailyNote(c.today);
  return (
    <div className="cr-panel" data-testid="cr-panel">
      <PlayerCard
        name={p.me.displayName}
        level={c.level}
        bannerId={c.equippedBanner}
        caption={p.me.kind === 'guest' ? 'Guest · Career' : 'Career'}
      />
      <ProgressBar career={c} />
      {next ? (
        <p className="cr-next" data-testid="cr-next-unlock">
          {next}
        </p>
      ) : (
        <p className="cr-next" data-testid="cr-next-unlock">
          Every banner unlocked. More rewards are coming.
        </p>
      )}
      {!c.enabled && (
        <p className="ro-hint bad" data-testid="cr-off">
          Career XP is switched off on this server: matches are recorded, but no XP is paid.
        </p>
      )}
      <section aria-label="Banners">
        <small className="mn-kicker">Banners</small>
        <ul className="cr-banners" style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>
          {c.banners.map((b) => (
            <BannerRow key={b.id} b={b} busy={p.busy} onEquip={p.onEquip} />
          ))}
        </ul>
      </section>
      <section aria-label="Recent matches and XP">
        <small className="mn-kicker">Recent XP</small>
        {c.recent.length === 0 ? (
          <p className="ro-sub ro-keep" data-testid="cr-recent-empty">
            No career matches yet. Play a match with at least one other real player to start earning XP.
          </p>
        ) : (
          <ul className="cr-recent" data-testid="cr-recent">
            {c.recent.slice(0, 6).map((s) => {
              const l = recentLine(s);
              return (
                <li key={s.matchId} data-testid="cr-recent-row">
                  <span>{l.text}</span>
                  {l.xp ? <span className="xp">{l.xp}</span> : <span className="none">no XP</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {note && (
        <p className="ro-hint" data-testid="cr-daily-note">
          {note}
        </p>
      )}
      <p className="cr-guest-note" data-testid="cr-rules-note">
        Closed beta rules ({c.rulesVersion}). Public match: 100 XP for a win, 50 for finishing. Private match:
        50 and 25. Leaving early pays nothing. A match needs at least two real players; bots, test and
        practice matches pay nothing.
      </p>
      {p.me.kind === 'guest' && (
        <p className="cr-guest-note" data-testid="cr-guest-note">
          {GUEST_CAREER_NOTE}
        </p>
      )}
    </div>
  );
}
