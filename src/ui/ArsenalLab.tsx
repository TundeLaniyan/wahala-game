/**
 * The EXPERIMENTAL generator arsenal in the match UI (docs/CAREER_ARSENAL_STAGE_A.md): a small chip in the HUD's right column
 * (beside the board, never over it) and the configuration picker in the pause menu of a LOCAL match. Both exist only when the
 * page enables the arsenal (`?arsenal` or the Test Lab) and the running match is local; switching applies at once, the match
 * is not restarted, and generators already laid keep the fuse and range they were laid with.
 */
import { commands } from '../app/session';
import { useGameStore } from '../app/store';
import { ARSENAL_INFOS, arsenalInfo, arsenalShort } from './menu/arsenalText';
import type { ArsenalKind } from '../sim';
import './combatLab.css';

/** The active configuration, small, under the minimap. Nothing for the standard generator. */
export function ArsenalChip() {
  const lab = useGameStore((s) => s.arsenalLab);
  const online = useGameStore((s) => s.online);
  if (online || lab.mine === 'standard') return null; // an online match is always the standard generator
  return (
    <div className="lab-chip" data-testid="arsenal-chip" data-kind={lab.mine} aria-live="polite">
      <b>GEN</b> {arsenalShort(lab.mine)}
      <small>{lab.bots ? 'You and the bots' : 'You only'}</small>
    </div>
  );
}

/** The pause menu's picker (local matches only). */
export function ArsenalPauseSection() {
  const lab = useGameStore((s) => s.arsenalLab);
  if (!commands.arsenalAvailable()) return null;
  const info = arsenalInfo(lab.mine);
  return (
    <section className="lab-pause" data-testid="arsenal-lab" aria-label="Generator arsenal test">
      <header>
        <small className="mn-kicker">Generator test · experimental · local only</small>
        <p>
          Pick a generator, then Resume. It changes this match at once; generators already laid keep their
          fuse.
        </p>
      </header>
      <div className="lab-levels three" role="radiogroup" aria-label="Generator configuration">
        {ARSENAL_INFOS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="radio"
            aria-checked={lab.mine === g.id}
            className={`lab-level${lab.mine === g.id ? ' on' : ''}`}
            data-testid={`arsenal-${g.id}`}
            onClick={() => commands.setArsenal(g.id as ArsenalKind, lab.bots)}
          >
            <b>{g.name.replace(' Generator', '')}</b>
            <small>{g.summary}</small>
          </button>
        ))}
      </div>
      <ul className="mn-gen-pros" data-testid="arsenal-notes">
        {info.advantages.map((t) => (
          <li key={t} className="pro">
            {t}
          </li>
        ))}
        {info.disadvantages.map((t) => (
          <li key={t} className="con">
            {t}
          </li>
        ))}
      </ul>
      <label className="lab-check">
        <input
          type="checkbox"
          data-testid="arsenal-bots"
          checked={lab.bots}
          disabled={lab.mine === 'standard'}
          onChange={(e) => commands.setArsenal(lab.mine, e.target.checked)}
        />{' '}
        Bots use it too (fair comparison)
      </label>
    </section>
  );
}
