/**
 * Match Setup, one screen (the step after Choose How to Play):
 *  - Ruleset: City Rumble's Free-for-All / Team Deathmatch / Last Player Standing, or Junction Blast's one ruleset. The game was
 *    chosen on the previous screen and is never offered here: the City Rumble setup has no Junction Blast choice and vice
 *    versa (decision QS1; Back returns to Choose How to Play);
 *  - "Select Arena": the arena / stage cards of the chosen game (ArenaPicker.tsx), always in view;
 *  - Opponents: how many fighters and the bot difficulty (one slider, "same for all" or mixed / per bot);
 *  - Match rules: only what the chosen mode has (length, friendly fire, blast shape, crowd throws ...).
 * Every control writes the real GameSettings (`commands.updateSettings`); Wahala Crush and the floor traps
 * are mandatory, so they appear as facts, not switches.
 */
import { useState } from 'react';
import { commands } from '../../app/session';
import { teamModeOf, teamModeText } from '../../app/rumbleModes';
import { RUMBLE_MODE_INFO } from '../../app/setupSummary';
import { useGameStore } from '../../app/store';
import { RUMBLE_SIZES } from '../../app/settings';
import { CHARACTERS, TIMED_MINUTES } from '../../sim';
import type { GameSettings, RumbleModeSetting } from '../../app/settings';
import {
  LEVEL_LABEL,
  allBotsPatch,
  botSlots,
  mixedRange,
  sharedLevel,
  slotLevel,
  slotPatch,
} from '../difficultyPicker';
import { ArenaPicker } from './ArenaPicker';
import { DifficultySlider } from './DifficultyControl';
import { MODE_CARDS, modeOf } from './modes';
import { Field, Option, PrimaryButton, ScreenFrame, SecondaryButton, Toggle } from './Frame';

type Set = (p: Partial<GameSettings>) => void;

/** Plain-language line under the difficulty control: who plays at which level. */
export function difficultyExplain(s: GameSettings): string {
  if (s.play === 'rumble') {
    if (!s.rumbleMixed) return `Every opponent plays at ${LEVEL_LABEL[s.difficulty]}.`;
    const { lo, hi } = mixedRange(s.difficulty);
    return `Mixed bot difficulty — each opponent uses a different difficulty level, from ${LEVEL_LABEL[lo]} to ${LEVEL_LABEL[hi]}, centred on ${LEVEL_LABEL[s.difficulty]}.`;
  }
  const shared = sharedLevel(s);
  if (shared) return `Every opponent plays at ${LEVEL_LABEL[shared]}.`;
  return `Mixed bot difficulty — each opponent has their own level: ${Array.from({ length: botSlots(s) }, (_, i) => `Bot ${i + 1} ${LEVEL_LABEL[slotLevel(s, i)]}`).join(', ')}.`;
}

function BotDifficulty({ s, set }: { s: GameSettings; set: Set }) {
  const rumble = s.play === 'rumble';
  // Classic: "set each bot" is on when the bots already differ (or the player asked for it)
  const [each, setEach] = useState(!rumble && sharedLevel(s) === null);
  const mixed = rumble ? s.rumbleMixed : each;
  const pickSame = (): void => {
    if (rumble) set({ rumbleMixed: false });
    else {
      setEach(false);
      set(allBotsPatch(slotLevel(s, 0)));
    }
  };
  const pickMixed = (): void => {
    if (rumble) set({ rumbleMixed: true });
    else setEach(true);
  };
  return (
    <Field label="Bot difficulty" testId="bot-difficulty">
      {rumble || !mixed ? (
        <DifficultySlider
          value={rumble ? s.difficulty : (sharedLevel(s) ?? s.difficulty)}
          onChange={(d) => set(allBotsPatch(d))}
          label={rumble && mixed ? 'Centre difficulty of the mixed roster' : 'Difficulty of all bots'}
          caption={rumble && mixed ? 'Centred on' : 'All bots'}
          testId="diff-slider"
        />
      ) : (
        <div className="mn-diff-list" data-testid="diff-each">
          {Array.from({ length: botSlots(s) }, (_, i) => (
            <DifficultySlider
              key={i}
              compact
              value={slotLevel(s, i)}
              onChange={(d) => set(slotPatch(s, i, d))}
              label={`Difficulty of bot ${i + 1}`}
              caption={`Bot ${i + 1}`}
              testId={`diff-bot-${i + 1}`}
            />
          ))}
        </div>
      )}
      <p className="mn-diff-explain" data-testid="level-hint" aria-live="polite">
        {difficultyExplain(s)}
      </p>
      {/* UR5: how the difficulty is spread is the advanced part; the slider and what it means come first */}
      <div className="mn-adv" data-testid="bot-mix">
        <small className="mn-adv-label">Advanced: how difficulty is set</small>
        <div className="mn-opts mn-seg" role="group" aria-label="How bot difficulty is set">
          <Option
            value={false}
            current={mixed}
            label="Same for all bots"
            onPick={pickSame}
            testId="bots-same"
          />
          <Option
            value={true}
            current={mixed}
            label={rumble ? 'Mixed roster' : 'Set each bot'}
            onPick={pickMixed}
            testId="mixed-roster"
          />
        </div>
      </div>
    </Field>
  );
}

/** A fixed fact of the chosen mode, shown where the choice would be (never a control that does nothing). */
function Fixed({ children, testId }: { children: string; testId: string }) {
  return (
    <span className="mn-badge locked" data-testid={testId}>
      {children}
    </span>
  );
}

function RumbleOpponents({ s, set }: { s: GameSettings; set: Set }) {
  const format = teamModeOf(s.rumbleMode);
  if (format) {
    const t = teamModeText(format);
    return (
      <>
        <Field label="Teams" hint={t.sides}>
          <Fixed testId="format-fighters">{`${t.size} · ${t.fighters} fighters`}</Fixed>
        </Field>
        <BotDifficulty s={s} set={set} />
      </>
    );
  }
  const team = s.rumbleMode === 'team';
  return (
    <>
      <Field
        label={team ? 'Teams' : 'Fighters'}
        hint={
          team
            ? 'You and AI teammates (Green) against the White team'
            : 'You plus AI bots, everyone for themselves'
        }
      >
        <div className="mn-opts">
          {RUMBLE_SIZES.map((n) => (
            <Option
              key={n}
              value={n}
              current={s.rumbleCompetitors}
              label={team ? `${n / 2} v ${n / 2}` : `${n}`}
              onPick={(v) => set({ rumbleCompetitors: v })}
              testId={`rumble-${n}`}
            />
          ))}
        </div>
      </Field>
      <BotDifficulty s={s} set={set} />
    </>
  );
}

function RumbleRules({ s, set }: { s: GameSettings; set: Set }) {
  const team = s.rumbleMode === 'team';
  const format = teamModeOf(s.rumbleMode);
  const timed = !format && s.rumbleMode !== 'survival';
  return (
    <>
      {format && (
        <>
          <Field label="Match length" hint="Respawn enabled">
            <Fixed testId="format-minutes">{`${teamModeText(format).minutes} min`}</Fixed>
          </Field>
          <Field label="Friendly fire" hint="Teammates are safe from your attacks.">
            <Fixed testId="format-ff">Off</Fixed>
          </Field>
        </>
      )}
      {timed && (
        <Field label="Match length" hint="Respawn enabled: the clock decides">
          <div className="mn-opts">
            {(TIMED_MINUTES as readonly (3 | 5)[]).map((m) => (
              <Option
                key={m}
                value={m}
                current={s.rumbleMinutes}
                label={`${m} min`}
                onPick={(v) => set({ rumbleMinutes: v })}
                testId={`minutes-${m}`}
              />
            ))}
          </div>
        </Field>
      )}
      {team && (
        <Field
          label="Friendly fire"
          hint={
            <span data-testid="ff-note">
              {s.friendlyFire
                ? 'Your blasts and vehicle can take out teammates. Careful!'
                : 'Teammates are safe from your attacks. Your own blast and vehicle still hurt you.'}
            </span>
          }
        >
          <div className="mn-opts">
            <Option
              value={false}
              current={s.friendlyFire}
              label="Off"
              onPick={() => set({ friendlyFire: false })}
              testId="ff-off"
            />
            <Option
              value={true}
              current={s.friendlyFire}
              label="On"
              onPick={() => set({ friendlyFire: true })}
              testId="ff-on"
            />
          </div>
        </Field>
      )}
      <p className="mn-note">
        <b>Power comes from eliminations.</b> Crates drop nothing in City Rumble: take rivals out to grow
        stronger.
      </p>
    </>
  );
}

function ClassicOpponents({ s, set }: { s: GameSettings; set: Set }) {
  return (
    <>
      <Field label="Fighters" hint="You plus 1-3 AI bots">
        <div className="mn-opts">
          {([2, 3, 4] as const).map((n) => (
            <Option
              key={n}
              value={n}
              current={s.competitors}
              label={`${n}`}
              onPick={(v) => set({ competitors: v })}
              testId={`players-${n}`}
            />
          ))}
        </div>
      </Field>
      <BotDifficulty s={s} set={set} />
    </>
  );
}

function ClassicRules({ s, set }: { s: GameSettings; set: Set }) {
  return (
    <>
      <Field
        label="Crowd throws"
        hint="The crowd throws bottles that briefly daze, and rarely something explosive (landing spot flagged first)"
      >
        <Toggle
          on={s.crowdThrows}
          label={s.crowdThrows ? 'On' : 'Off'}
          onChange={(crowdThrows) => set({ crowdThrows })}
          testId="toggle-crowd"
        />
      </Field>
      <Field label="Wahala Crush" hint="The board closes in near the end of every Junction Blast match">
        <span className="mn-badge locked" data-testid="crush-badge">
          Always on
        </span>
      </Field>
      <p className="mn-note" data-testid="traps-note">
        <b>Every match:</b> floor traps erupt at <b>0:30</b> and <b>0:15</b> (cannot be switched off). Stage
        hazards depend on the arena.
      </p>
    </>
  );
}

const sublabelOf = (id: string): string | undefined => RUMBLE_MODE_INFO.find((m) => m.id === id)?.sublabel;

/**
 * The ruleset panel of the chosen game. City Rumble: its rulesets (writes the real `rumbleMode`). Junction Blast: its one
 * ruleset, as a plain description. The other game is never offered here (decision QS1).
 */
function Ruleset({ s, set }: { s: GameSettings; set: Set }) {
  const rumbleModes = MODE_CARDS.filter((m) => m.id !== 'classic');
  const rumble = s.play === 'rumble';
  const format = rumble ? teamModeOf(s.rumbleMode) : null;
  const note = rumble ? RUMBLE_MODE_INFO.find((m) => m.id === s.rumbleMode)?.note : undefined;
  return (
    <section className="mn-group mn-panel mn-style" aria-labelledby="style-title" data-testid="battle-style">
      <header className="mn-group-head">
        <h3 id="style-title">{rumble ? 'City Rumble mode' : 'Junction Blast'}</h3>
      </header>
      <p className="mn-style-blurb" data-testid="style-blurb">
        {rumble
          ? 'Open 3D arenas. Generators, special attacks and rival fighters.'
          : 'Grid battles. Cross-shaped explosions. Tactical generator action.'}
      </p>
      {rumble && (
        <div className="mn-opts mn-seg mn-rumble-modes" role="group" aria-label="City Rumble mode">
          {rumbleModes.map((m) => (
            <Option
              key={m.id}
              value={m.id as RumbleModeSetting}
              current={s.rumbleMode}
              label={
                <span>
                  {m.name}
                  {sublabelOf(m.id) && <small>{sublabelOf(m.id)}</small>}
                </span>
              }
              title={m.rule}
              onPick={(rumbleMode) => set({ rumbleMode })}
              testId={`mode-${m.id}`}
            />
          ))}
        </div>
      )}
      {format && (
        <p className="mn-mode-goal" data-testid="mode-goal">
          {teamModeText(format).todo} <b>{teamModeText(format).win}</b>
        </p>
      )}
      {note && (
        <p className="mn-mode-goal" data-testid="mode-note">
          {note}
        </p>
      )}
    </section>
  );
}

export function SetupScreen() {
  const s = useGameStore((st) => st.settings);
  useGameStore((st) => st.portraitsVersion);
  const set: Set = (p) => commands.updateSettings(p);
  const rumble = s.play === 'rumble';
  const mode = MODE_CARDS.find((m) => m.id === modeOf(s))!;
  const fighter = CHARACTERS[s.character];
  // opened with Edit from the review: the button goes back there instead of on to the fighters
  const editing = useGameStore((st) => st.menu.stack.includes('ready'));
  return (
    <ScreenFrame
      id="setup"
      kicker={rumble ? `City Rumble · ${mode.name}` : 'Junction Blast'}
      title="Match setup"
      status={
        <button
          type="button"
          className="mn-link mn-fighter-chip"
          data-testid="setup-fighter"
          aria-label={`Your fighter: ${fighter.name}. Change fighter`}
          onClick={() => commands.menuOpen('fighter')}
        >
          Fighter: <b>{fighter.name}</b> · change
        </button>
      }
      actions={
        editing ? (
          <PrimaryButton testId="menu-continue" onClick={() => commands.menuContinue()}>
            Back to review
          </PrimaryButton>
        ) : (
          <>
            <SecondaryButton testId="menu-continue" onClick={() => commands.menuContinue()}>
              Review match
            </SecondaryButton>
            <PrimaryButton testId="setup-start" onClick={() => commands.start()}>
              Start match
            </PrimaryButton>
          </>
        )
      }
    >
      <div className="mn-setup2" data-testid={rumble ? 'rumble-setup' : 'classic-setup'}>
        <ArenaPicker />
        <div className="mn-setup2-side">
          <Ruleset s={s} set={set} />
          <section className="mn-group mn-panel" aria-labelledby="opp-title">
            <header className="mn-group-head">
              <h3 id="opp-title">Opponents</h3>
            </header>
            {rumble ? <RumbleOpponents s={s} set={set} /> : <ClassicOpponents s={s} set={set} />}
          </section>
          <section className="mn-group mn-panel" aria-labelledby="rules-title">
            <header className="mn-group-head">
              <h3 id="rules-title">Match rules</h3>
            </header>
            {rumble ? <RumbleRules s={s} set={set} /> : <ClassicRules s={s} set={set} />}
          </section>
        </div>
      </div>
    </ScreenFrame>
  );
}
