/**
 * The loadout half of the Fighter & Loadout screen (docs/CAREER_ARSENAL_STAGE_A.md): the four slots, the name, the generator
 * configuration, the secondary ability (the fighter's own melee) and the appearance. It edits the working copy of the selected
 * slot in the store (`app/loadoutActions.ts`); the fighter itself is chosen with the roster beside it.
 *
 * Honesty rules (decision CA4): nothing is shown as playable that the game cannot play. Only the standard generator is
 * offered in the public game; the experimental ones appear only when the page enables the arsenal (`?arsenal`, Test Lab). The
 * only secondary is the fighter's melee (a fixed fact). Looks are cosmetic; a locked one can be previewed, never equipped.
 */
import { useEffect, useState } from 'react';
import { arsenalEnabled } from '../../app/arsenalFlag';
import {
  chooseSlot,
  commitLoadoutDraft,
  duplicateLoadoutTo,
  editLoadout,
  isDirty,
  nextSlot,
  resetLoadout,
  revertLoadout,
  saveLoadout,
} from '../../app/loadoutActions';
import { LOADOUT_NAME_MAX, effectiveGenerator } from '../../app/loadouts';
import type { LookChoice } from '../../app/loadouts';
import { LookPicker } from './LookPicker';
import { useGameStore } from '../../app/store';
import { commands } from '../../app/session';
import { ARSENAL_KINDS } from '../../sim';
import type { ArsenalKind } from '../../sim';
import { ARSENAL_INFOS, arsenalInfo } from './arsenalText';
import { fighterInfo } from './fighters';

/** The four slots: one tap switches (unsaved edits of the slot you leave are saved). */
export function LoadoutSlots() {
  const { book, draft } = useGameStore((s) => s.loadouts);
  return (
    <div className="mn-slots" role="group" aria-label="Loadout slots" data-testid="loadout-slots">
      {book.slots.map((s) => {
        const on = s.slot === book.active;
        const shown = on ? draft : s;
        return (
          <button
            key={s.slot}
            type="button"
            aria-pressed={on}
            className={`mn-slot${on ? ' on' : ''}`}
            data-testid={`loadout-slot-${s.slot}`}
            onClick={() => {
              commands.click();
              chooseSlot(s.slot);
            }}
          >
            <small>Slot {s.slot + 1}</small>
            <b>{shown.name}</b>
            <span className="mn-slot-fighter">{fighterInfo(shown.fighter).name}</span>
          </button>
        );
      })}
    </div>
  );
}

function GeneratorChoice() {
  const { draft } = useGameStore((s) => s.loadouts);
  const on = arsenalEnabled();
  const shown = on ? draft.generator : 'standard';
  const info = arsenalInfo(shown);
  return (
    <div className="mn-fact mn-gen" data-testid="loadout-generator">
      <small>Generator · button A</small>
      {on ? (
        <div className="mn-gen-pick" role="radiogroup" aria-label="Generator configuration">
          {ARSENAL_INFOS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={draft.generator === g.id}
              className={`mn-gen-opt${draft.generator === g.id ? ' on' : ''}`}
              data-testid={`gen-${g.id}`}
              onClick={() => {
                commands.click();
                editLoadout({ generator: g.id as ArsenalKind });
              }}
            >
              {g.name.replace(' Generator', '')}
            </button>
          ))}
        </div>
      ) : (
        <b>{info.name}</b>
      )}
      <p data-testid="loadout-generator-summary">{info.summary}</p>
      {on ? (
        <ul className="mn-gen-pros" data-testid="loadout-generator-notes">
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
      ) : (
        <span className="mn-fact-meta" data-testid="loadout-generator-standard-only">
          Standard only in this build.
        </span>
      )}
      {on && (
        <span className="mn-fact-meta" data-testid="loadout-generator-local">
          Experimental · local matches only · never in online play
        </span>
      )}
    </div>
  );
}

/** Name, Save / Duplicate / Reset / Revert, the generator, the melee and the look of the selected slot. */
export function LoadoutPanel({
  shownLook,
  onPreviewLook,
}: {
  shownLook: LookChoice;
  onPreviewLook(look: LookChoice): void;
}) {
  const { book, draft } = useGameStore((s) => s.loadouts);
  const syncNote = useGameStore((s) => s.looks.note);
  const [flash, setFlash] = useState<string | null>(null);
  const dirty = isDirty({ book, draft });
  const f = fighterInfo(draft.fighter);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(t);
  }, [flash]);
  // leaving the screen keeps what the player edited
  useEffect(() => () => commitLoadoutDraft(), []);
  const copyTo = nextSlot(book.active);
  const playedGenerator = effectiveGenerator(draft, arsenalEnabled());
  return (
    <div className="mn-loadout" data-testid="loadout-panel">
      <div className="mn-loadout-name">
        <label>
          <small>Loadout name</small>
          <input
            type="text"
            value={draft.name}
            maxLength={LOADOUT_NAME_MAX}
            data-testid="loadout-name"
            aria-label="Loadout name"
            enterKeyHint="done"
            autoComplete="off"
            onChange={(e) => editLoadout({ name: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation(); // typing never reaches the menu's keyboard navigation
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
        </label>
        <button
          type="button"
          className="mn-btn mn-secondary mn-mini"
          data-testid="loadout-save"
          disabled={!dirty}
          onClick={() => {
            saveLoadout();
            setFlash('Saved');
          }}
        >
          {dirty ? 'Save' : 'Saved ✓'}
        </button>
      </div>
      <div className="mn-loadout-tools" role="group" aria-label="Loadout tools">
        <button
          type="button"
          className="mn-chip"
          data-testid="loadout-duplicate"
          onClick={() => {
            duplicateLoadoutTo(copyTo);
            setFlash(`Copied to slot ${copyTo + 1}`);
          }}
        >
          Copy to slot {copyTo + 1}
        </button>
        <button
          type="button"
          className="mn-chip"
          data-testid="loadout-reset"
          onClick={() => {
            resetLoadout();
            setFlash('Reset');
          }}
        >
          Reset
        </button>
        <button
          type="button"
          className="mn-chip"
          data-testid="loadout-revert"
          disabled={!dirty}
          onClick={() => {
            revertLoadout();
            setFlash('Changes undone');
          }}
        >
          Undo changes
        </button>
        <span className="mn-loadout-flash" role="status" data-testid="loadout-flash">
          {flash ?? (dirty ? 'Unsaved changes' : (syncNote ?? ''))}
        </span>
      </div>
      <GeneratorChoice />
      <div className="mn-loadout-pair">
        <div className="mn-fact" data-testid="fighter-skill">
          <small>Melee · button B</small>
          <b>{f.skillName}</b>
          <p>{f.skillText}</p>
        </div>
        <LookPicker shown={shownLook} onPreview={onPreviewLook} />
      </div>
      <span hidden data-testid="loadout-played-generator">
        {playedGenerator}
      </span>
    </div>
  );
}

export const ALL_ARSENAL: readonly ArsenalKind[] = ARSENAL_KINDS;
