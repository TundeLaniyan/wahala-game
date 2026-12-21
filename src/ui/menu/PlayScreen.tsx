/**
 * Choose How to Play: the two games, both visible at once (no carousel), CITY RUMBLE first and most prominent (decision FU2-4)
 * and JUNCTION BLAST (the grid mode, formerly Junction Blast; decision QS1) beside it. Quick Start is not here any more: it is
 * the first button on Home. Each card opens Match Setup for that game only: the City Rumble setup has no Junction Blast
 * choice and the Junction Blast setup has no City Rumble choice (Back returns here). Everything writes the real
 * `GameSettings` through `commands`; the rules are never changed from here. The internal id of Junction Blast stays
 * `classic` (saved settings, sim rulesets, test ids); only the words the player reads changed.
 */
import { commands } from '../../app/session';
import { useGameStore } from '../../app/store';
import { RUMBLE_ARENA_IDS, STANDARD_ARENA_IDS } from '../../sim';
import { stagePreviewUrl } from './arenaInfo';
import { ScreenFrame } from './Frame';

/** The card copy (pure data: unit-tested, and the words the founder approved for the two games). */
export const PLAY_CHOICES = {
  rumble: {
    name: 'City Rumble',
    tag: 'Open 3D arenas',
    text: 'Open 3D arenas. Generators, special attacks and rival fighters.',
    blast: 'Radial blast',
    blastHint: 'Explosions spread out in a round shape.',
  },
  classic: {
    name: 'Junction Blast',
    tag: 'Grid battles',
    text: 'Grid battles. Cross-shaped explosions. Tactical generator action.',
    blast: 'Cross blast',
    blastHint: 'Explosions shoot out in straight lines, like a plus sign.',
  },
} as const;

/**
 * UR10: the blast shape of a game, drawn from the real rule (City Rumble: radial / round; Junction Blast: cross). A 7 x 7
 * grid of tiles with the generator in the middle; the lit tiles are the ones an explosion of range 2 reaches. Decorative
 * (the words beside it carry the meaning), so it is hidden from screen readers.
 */
export function blastTiles(kind: 'radial' | 'cross', range = 2): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let y = -range; y <= range; y++)
    for (let x = -range; x <= range; x++) {
      const lit = kind === 'cross' ? x === 0 || y === 0 : Math.hypot(x, y) <= range + 0.3;
      if (lit) out.push({ x, y });
    }
  return out;
}

function BlastShape({ kind }: { kind: 'radial' | 'cross' }) {
  return (
    <svg className={`mn-blast ${kind}`} viewBox="-3.5 -3.5 7 7" aria-hidden focusable="false">
      <rect x="-3.5" y="-3.5" width="7" height="7" rx="0.6" className="bg" />
      {blastTiles(kind).map((t) => (
        <rect
          key={`${t.x},${t.y}`}
          x={t.x - 0.44}
          y={t.y - 0.44}
          width="0.88"
          height="0.88"
          rx="0.12"
          className={t.x === 0 && t.y === 0 ? 'core' : 'lit'}
        />
      ))}
    </svg>
  );
}

export function PlayScreen() {
  useGameStore((st) => st.portraitsVersion);
  const selected = useGameStore((st) => st.settings.play);
  return (
    <ScreenFrame id="play" kicker="Choose mode" title="Choose your mode">
      <div className="mn-play" role="group" aria-label="Choose your mode">
        <PlayCard
          id="rumble"
          testId="home-rumble"
          preview={stagePreviewUrl(RUMBLE_ARENA_IDS[0]!)}
          flagship
          autoFocus
          selected={selected === 'rumble'}
          onPick={() => {
            commands.updateSettings({ play: 'rumble' });
            commands.menuOpen('setup');
          }}
        />
        <PlayCard
          id="classic"
          testId="home-classic"
          preview={stagePreviewUrl(STANDARD_ARENA_IDS[0]!)}
          selected={selected === 'classic'}
          onPick={() => {
            commands.updateSettings({ play: 'classic' });
            commands.menuOpen('setup');
          }}
        />
      </div>
    </ScreenFrame>
  );
}

function PlayCard(props: {
  id: 'classic' | 'rumble';
  testId: string;
  preview: string;
  onPick: () => void;
  flagship?: boolean;
  autoFocus?: boolean;
  selected?: boolean;
}) {
  const c = PLAY_CHOICES[props.id];
  return (
    <div
      className={`mn-play-card ${props.id}${props.flagship ? ' flagship' : ''}${props.selected ? ' selected' : ''}`}
      data-selected={props.selected ? 'true' : 'false'}
    >
      <button
        type="button"
        className="mn-play-main"
        data-testid={props.testId}
        data-autofocus={props.autoFocus ? '' : undefined}
        aria-label={`${c.name}. ${c.text} ${c.blast}: ${c.blastHint}${props.selected ? ' Currently selected.' : ''}`}
        onClick={props.onPick}
      >
        <span className="mn-play-pic" style={{ backgroundImage: `url(${props.preview})` }} aria-hidden>
          <span className="mn-play-blast" data-testid={`blast-${props.id}`}>
            <BlastShape kind={props.id === 'classic' ? 'cross' : 'radial'} />
            <i>{c.blast}</i>
          </span>
          {props.selected && <span className="mn-play-sel">Selected</span>}
        </span>
        <span className="mn-play-tag">{c.tag}</span>
        <span className="mn-play-text">
          <b>{c.name}</b>
          <span>{c.text}</span>
        </span>
        <span className="mn-play-go" aria-hidden>
          Choose →
        </span>
      </button>
    </div>
  );
}
