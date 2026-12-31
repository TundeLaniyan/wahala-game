/**
 * The team-combat experiment's set-up on a Test Lab card (docs/TEAM_COMBAT_EXPERIMENT.md): same-target lockout A / B / C, the
 * stage and the stage hazards. The same profile can be switched live from the pause menu (`LockoutPicker`), so a tester
 * compares A, B and C inside one match without rebuilding or restarting.
 */
import { commands } from '../../app/session';
import { COMBAT_PROFILES, COMBAT_PROFILE_IDS, RUMBLE_ARENA_IDS, getArena } from '../../sim';
import { setExperimentField, switchProfileLive } from '../../testlab/labActions';
import { useLab } from '../../testlab/labStore';

/** Same-target lockout A / B / C chips. `live`: switch the running match too (the pause menu). */
export function LockoutPicker(props: { live?: boolean }) {
  const profile = useLab((s) => s.experiment.profile);
  return (
    <>
      <h4>Same-target lockout</h4>
      <div className="mn-opts" role="group" aria-label="Same-target lockout">
        {COMBAT_PROFILE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`chip mn-opt${id === profile ? ' on' : ''}`}
            data-testid={`experiment-profile-${COMBAT_PROFILES[id].letter}`}
            aria-pressed={id === profile}
            title={COMBAT_PROFILES[id].summary}
            onClick={() => {
              commands.click();
              if (props.live) switchProfileLive(id, (p) => commands.setCombatProfile(p));
              else setExperimentField('profile', id);
            }}
          >
            {COMBAT_PROFILES[id].name}
          </button>
        ))}
      </div>
      <small className="dim" data-testid="experiment-profile-summary">
        {COMBAT_PROFILES[profile].summary}
      </small>
    </>
  );
}

export function ExperimentSetup() {
  const cfg = useLab((s) => s.experiment);
  return (
    <div className="tl-rumble" data-testid="experiment-setup">
      <h4>Set-up</h4>
      <LockoutPicker />
      <h4>Stage</h4>
      <div className="mn-opts" role="group" aria-label="Stage">
        {RUMBLE_ARENA_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={`chip mn-opt${id === cfg.arenaId ? ' on' : ''}`}
            data-testid={`experiment-stage-${id}`}
            aria-pressed={id === cfg.arenaId}
            onClick={() => {
              commands.click();
              setExperimentField('arenaId', id);
            }}
          >
            {getArena(id).name.replace(/^WAHALA! /, '')}
          </button>
        ))}
      </div>
      <h4>Stage hazards</h4>
      <div className="mn-opts" role="group" aria-label="Stage hazards">
        {[false, true].map((on) => (
          <button
            key={String(on)}
            type="button"
            className={`chip mn-opt${on === cfg.stageHazards ? ' on' : ''}`}
            data-testid={`experiment-hazards-${on ? 'on' : 'off'}`}
            aria-pressed={on === cfg.stageHazards}
            onClick={() => {
              commands.click();
              setExperimentField('stageHazards', on);
            }}
          >
            {on ? 'On' : 'Off (the experiment is the only variable)'}
          </button>
        ))}
      </div>
    </div>
  );
}
