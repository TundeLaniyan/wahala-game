/**
 * Fighter select: the roster (read from the character registry, so a new fighter appears without a
 * redesign) beside the selected fighter's portrait, name, one-line description, real stats and abilities.
 * Built to be understood without scrolling on a phone: the selected fighter's card comes first, the roster
 * is a compact strip. The roster is exactly the PLAYABLE heroes (`CHARACTER_IDS`); the district bosses are campaign
 * characters (briefings, boss introductions), never selectable here (decision PS1). No ratings, ranks or locked slots: every fighter is playable and differs only in what
 * the game actually does (melee, recovery and effect come from the sim data and config).
 */
import { useEffect, useState } from 'react';
import { lookById } from '../../assets/fighterLooks';
import { editLoadout } from '../../app/loadoutActions';
import { effectiveLook } from '../../app/loadouts';
import type { LookChoice } from '../../app/loadouts';
import { commands } from '../../app/session';
import { useGameStore } from '../../app/store';
import { loadRumbleOnline, rumbleOnlineAvailable } from '../../online/rumbleEntry';
import type { CharacterId } from '../../sim';
import { fighterArt } from './art';
import { ROSTER, fighterInfo } from './fighters';
import { FighterImage } from './FighterImage';
import { PrimaryButton, ScreenFrame } from './Frame';
import { LoadoutPanel, LoadoutSlots } from './LoadoutPanel';

function Stats({ id }: { id: CharacterId }) {
  const f = fighterInfo(id);
  return (
    <dl className="mn-stats" data-testid="fighter-stats">
      <div>
        <dt>Melee</dt>
        <dd>{f.skillName}</dd>
      </div>
      <div>
        <dt>Ready again</dt>
        <dd>{f.skillCooldown} sec</dd>
      </div>
      <div>
        <dt>Effect</dt>
        <dd>{f.skillEffect}</dd>
      </div>
    </dl>
  );
}

export function FighterScreen() {
  const current = useGameStore((s) => s.settings.character);
  useGameStore((s) => s.portraitsVersion);
  const slot = useGameStore((s) => s.loadouts.book.active);
  const draft = useGameStore((s) => s.loadouts.draft);
  const owned = useGameStore((s) => s.looks.owned);
  // a platform build opened with ?online: bring the account's loadouts and owned looks in (nothing elsewhere)
  useEffect(() => {
    if (rumbleOnlineAvailable()) void loadRumbleOnline().then((online) => online?.syncLoadouts());
  }, []);
  // the look being previewed belongs to this slot and fighter; otherwise the preview shows what is equipped
  const previewKey = `${slot}:${current}`;
  const [preview, setPreview] = useState<{ key: string; look: LookChoice } | null>(null);
  const shownLook = preview?.key === previewKey ? preview.look : effectiveLook(draft, owned);
  const shownUrl = shownLook === 'default' ? null : commands.lookPreview(current, shownLook);
  const pick = (id: CharacterId) => {
    commands.click();
    editLoadout({ fighter: id }); // the working copy of the selected slot; mirrored into the real settings at once
  };
  const f = fighterInfo(current);
  return (
    <ScreenFrame
      id="fighter"
      kicker="Your fighter"
      title="Fighter & Loadout"
      className="mn-loadout-screen"
      status={
        <span className="mn-chosen">
          Slot {slot + 1} · <b>{f.name}</b>
        </span>
      }
      actions={
        <PrimaryButton testId="menu-continue" onClick={() => commands.menuContinue()}>
          Confirm loadout
        </PrimaryButton>
      }
    >
      <LoadoutSlots />
      <div className="mn-fighters2">
        <article className="mn-fighter-card" data-testid="fighter-detail" aria-live="polite">
          <div className="mn-fighter-hero" key={current}>
            {shownUrl ? (
              <img
                className="mn-fighter-img mn-look-preview"
                src={shownUrl}
                alt={`${f.name} wearing ${lookById(shownLook)?.name}, in-game model`}
                data-testid="look-preview"
                data-look={shownLook}
              />
            ) : (
              <FighterImage id={current} art={fighterArt(current)} sizes="(max-width: 700px) 42vw, 420px" />
            )}
          </div>
          <div className="mn-fighter-info">
            <small className="mn-kicker">Selected fighter</small>
            <h3 className="mn-fighter-name" data-testid="fighter-name">
              {f.name}
            </h3>
            <p className="mn-fighter-tagline" data-testid="fighter-tagline">
              {f.tagline}
            </p>
            <Stats id={current} />
          </div>
        </article>
        <div className="mn-abil-col">
          <LoadoutPanel
            shownLook={shownLook}
            onPreviewLook={(look) => setPreview({ key: previewKey, look })}
          />
        </div>
        <div className="mn-roster" role="group" aria-label="Playable fighters" data-testid="roster">
          <small className="mn-kicker mn-roster-head" data-testid="roster-count">
            Playable fighters · {ROSTER.length}
          </small>
          {ROSTER.map((id) => {
            const on = id === current;
            const info = fighterInfo(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                className={`mn-roster-card${on ? ' on' : ''}`}
                data-testid={`char-${id}`}
                data-autofocus={on ? '' : undefined}
                onClick={() => pick(id)}
                onDoubleClick={() => commands.menuContinue()}
              >
                <span className="mn-roster-pic">
                  <FighterImage id={id} art={fighterArt(id)} sizes="(max-width: 700px) 30vw, 120px" />
                </span>
                <span className="mn-roster-text">
                  <b>{info.name}</b>
                  <small>{info.tagline}</small>
                </span>
              </button>
            );
          })}
        </div>
        <p className="mn-fineprint" data-testid="fighter-fineprint">
          Menu artwork is concept art; in the match every fighter plays as their 3D model. The district bosses
          appear in the campaign and are not playable.
        </p>
      </div>
    </ScreenFrame>
  );
}
