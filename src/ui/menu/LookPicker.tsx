/**
 * The appearance half of a loadout: the fighter's own look and their outfit looks (assets/fighterLooks.ts). One tap previews
 * any look, locked or not; only an owned one gets an Equip button. Ownership is what the account said (`store.looks`): offline
 * or signed out nothing beyond the default is owned, and the requirement is shown instead.
 */
import { DEFAULT_SWATCH, lookRequirement, looksOf } from '../../assets/fighterLooks';
import { editLoadout } from '../../app/loadoutActions';
import { effectiveLook } from '../../app/loadouts';
import type { LookChoice } from '../../app/loadouts';
import { commands } from '../../app/session';
import { useGameStore } from '../../app/store';

const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
export const DEFAULT_LOOK_NAME = 'Standard look';

export function LookPicker({
  shown,
  onPreview,
}: {
  /** The look on show in the preview. */
  shown: LookChoice;
  onPreview(look: LookChoice): void;
}) {
  const draft = useGameStore((s) => s.loadouts.draft);
  const owned = useGameStore((s) => s.looks.owned);
  const equipped = effectiveLook(draft, owned);
  const options = [
    { id: 'default' as LookChoice, name: DEFAULT_LOOK_NAME, swatch: DEFAULT_SWATCH[draft.fighter] },
    ...looksOf(draft.fighter).map((l) => ({ id: l.id as LookChoice, name: l.name, swatch: l.swatch })),
  ];
  const isOwned = (id: LookChoice): boolean => id === 'default' || owned.includes(id);
  const current = options.find((o) => o.id === shown) ?? options[0]!;
  const state = current.id === equipped ? 'equipped' : isOwned(current.id) ? 'owned' : 'locked';
  return (
    <div className="mn-fact mn-look" data-testid="loadout-look">
      <small>Appearance</small>
      <div className="mn-looks" role="radiogroup" aria-label="Outfit looks">
        {options.map((o) => {
          const locked = !isOwned(o.id);
          const word = o.id === equipped ? 'equipped' : locked ? 'locked' : 'owned';
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={o.id === current.id}
              aria-label={`${o.name}, ${word}`}
              title={o.name}
              className={`mn-look-opt${o.id === current.id ? ' on' : ''}`}
              style={{
                background: `linear-gradient(160deg, ${css(o.swatch[0])} 0 55%, ${css(o.swatch[1])} 55% 100%)`,
              }}
              data-testid={`look-${o.id}`}
              data-state={word}
              onClick={() => {
                commands.click();
                onPreview(o.id);
              }}
            >
              <span aria-hidden>{word === 'equipped' ? '✓' : locked ? <LockMark /> : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="mn-look-line" data-testid="look-status" data-state={state} role="status">
        <span>
          <b>{current.name}</b>{' '}
          {state === 'equipped'
            ? 'Equipped'
            : state === 'locked' && current.id !== 'default'
              ? `Locked: ${lookRequirement(current.id)}`
              : 'Owned'}
        </span>
        {state === 'owned' && (
          <button
            type="button"
            className="mn-chip"
            data-testid="look-equip"
            onClick={() => {
              commands.click();
              editLoadout({ look: current.id });
            }}
          >
            Equip
          </button>
        )}
      </div>
    </div>
  );
}

function LockMark() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
      <path d="M4 7V5a4 4 0 0 1 8 0v2h1v7H3V7zm2 0h4V5a2 2 0 0 0-4 0z" />
    </svg>
  );
}
