import { useLayoutEffect, useRef, useState } from 'react';
import type { BossFeedback, CampaignHud, EnemyHud, StageAlert, StreakHud, SuddenDeathHud } from '../app/hud';
import type { MissionView } from '../sim';
import type { Toast } from '../app/store';
import { useGameStore } from '../app/store';
import { rootRect, rootSize } from '../platform/viewport';
import { RAIL_GAP, railBox, railBoxRight } from './hudRailGeometry';
import type { RailBox } from './hudRailGeometry';
import { noticeColumn } from './hudZones';
import type { NoticeColumn } from './hudZones';
import { CampaignHealth } from './CampaignHealth';
import { FieldGoal } from './FieldGoal';
import { KillFeed } from './KillFeed';
import { MissionPanel } from './MissionPanel';
import { RaidGoal } from './RaidGoal';
import type { RaidHud } from '../app/raidHud';
import type { RouteCue } from '../app/routeGuide';
import { RuleBanner, StageAlerts } from './StageAlerts';
import { StreakStatus } from './StreakStatus';
import { StreakIcon } from './streakIcons';
import { SuddenDeathCard, SuddenDeathClock, SuddenDeathFlash } from './SuddenDeath';
import './HudRail.css';

export interface HudRailProps {
  alerts: StageAlert[];
  toasts: Toast[];
  ruleBanner: string | null;
  /** Rumble sudden death: the blast clock. */
  suddenDeath?: SuddenDeathHud | null;
  /** City Rumble (follow camera): the column sits top-centre, above the followed player. */
  rumble: boolean;
  /** The local fighter's kill-streak rewards (decision SK4); null when the ruleset has none. */
  streak?: StreakHud | null;
  /** The local fighter is standing (while down only the stored QUICK HANDS card shows). */
  alive?: boolean;
  /** Campaign mission picture (null in a normal match: the panel renders nothing). */
  mission?: MissionView | null;
  /** Campaign health of the local player and the enemies with a bar on screen (null / [] in a normal match). */
  campaign?: CampaignHud | null;
  enemies?: readonly EnemyHud[];
  /** A boss mission's bar cues (decisions BH1-BH3). */
  bossFeedback?: BossFeedback | null;
  /** Classic raid: the current objective and the way to it (null outside a raid). */
  raid?: RaidHud | null;
  /** Field mission: the way to the current objective along the walkable route (decision MG6). */
  fieldCue?: RouteCue | null;
}

/**
 * The only place transient text appears during play: essential notices (stage-hazard alerts, the arena rule
 * during the countdown, status toasts) and, when enabled, the subtitle of the voice line playing now. On the
 * standard arenas it is a column beside the board, sized from where the board is on screen so it never covers
 * a playable tile (see hudRail.ts) and ends above the touch move pad; the crowd's reactions are voice clips, never text.
 * Top to bottom: the sudden-death status, the arena rule, stage alerts, the mission panel (HC5), the kill feed (HC1),
 * status toasts (shield used, QUICK HANDS stored / resumed ...), the kill-streak cards, the subtitle. What does not
 * fit is clipped at the bottom, so the most important blocks come first. See docs/HUD_COMBAT.md.
 */
export function HudRail({
  alerts,
  toasts,
  ruleBanner,
  suddenDeath = null,
  rumble,
  streak = null,
  alive = true,
  mission = null,
  campaign = null,
  enemies = [],
  bossFeedback = null,
  raid = null,
  fieldCue = null,
}: HudRailProps) {
  const board = useGameStore((s) => s.board);
  const subtitle = useGameStore((s) => s.subtitle);
  const mode = useGameStore((s) => s.settings.subtitles);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<RailBox | null>(null);

  // the touch move pad (phones) is an obstruction: the rail ends above it
  const [padTop, setPadTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const pad = document.querySelector('[data-testid="stick-pad"]');
      const top = pad ? Math.round(rootRect(pad).top) : null;
      setPadTop((prev) => (prev === top ? prev : top));
    };
    measure();
    const raf = requestAnimationFrame(measure); // the pad mounts beside the HUD, maybe after this effect
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [board, rumble]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (rumble || !el) {
      setBox(null);
      return;
    }
    const r = rootRect(el);
    const next = railBox(board, r.left, r.top, rootSize().height);
    setBox((prev) => (prev?.width === next?.width && prev?.maxHeight === next?.maxHeight ? prev : next));
  }, [board, rumble]);

  // the mission panel and the kill feed (the combat blocks) stop above the touch move pad; the rest of the rail keeps
  // its own height (the arena rule must fit whole). Measured every render: the block's top depends only on what is above it.
  const combatRef = useRef<HTMLDivElement>(null);
  const [combatMax, setCombatMax] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = combatRef.current;
    const next =
      !el || padTop === null ? null : Math.max(0, Math.floor(padTop - RAIL_GAP - rootRect(el).top));
    setCombatMax((prev) => (prev === next ? prev : next));
  });

  // landscape phone with the touch controls: the kill feed moves to the strip right of the board (the left rail is a
  // short strip shared with the mission panel); it ends above the action buttons
  const [side, setSide] = useState<RailBox | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (rumble || !el || padTop === null || rootSize().height > 520 || !board) {
      setSide(null);
      return;
    }
    const buttons = [...document.querySelectorAll('.abtn')].map((b) => rootRect(b).top);
    const limit = buttons.length > 0 ? Math.min(...buttons) : null;
    const view = rootSize();
    const next = railBoxRight(board, view.width, 10, rootRect(el).top, view.height, limit);
    setSide((prev) => (prev?.width === next?.width && prev?.maxHeight === next?.maxHeight ? prev : next));
  }, [board, rumble, padTop]);

  // City Rumble (follow camera): the notices hang in a column on the left edge, under the Rumble panel, and stop above
  // the play zone around the fighter (hudZones.ts). Measured from the panel's real bottom (it grows with its lists).
  const [edge, setEdge] = useState<(NoticeColumn & { top: number }) | null>(null);
  useLayoutEffect(() => {
    if (!rumble) {
      setEdge(null);
      return;
    }
    const measure = (): void => {
      const panel = document.querySelector('.rh-panel');
      const top = Math.round((panel ? rootRect(panel).bottom : 56) + 8);
      const view = rootSize();
      const col = noticeColumn(view.width, view.height, top, padTop);
      setEdge((prev) =>
        prev && prev.top === top && prev.width === col.width && prev.maxHeight === col.maxHeight
          ? prev
          : { ...col, top },
      );
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const panel = document.querySelector('.rh-panel');
    const watch = panel && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (panel) watch?.observe(panel);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      watch?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [rumble, padTop]);

  const showSubtitle = subtitle !== null && (mode === 'on' || mode === 'large');
  return (
    <>
      {rumble && suddenDeath?.flash && (
        <div className="hud-rail rail-top" data-testid="hud-rail-sd">
          <SuddenDeathFlash sd={suddenDeath} />
        </div>
      )}
      <div
        ref={ref}
        className={`hud-rail${rumble ? ' rail-edge' : ''}`}
        data-testid="hud-rail"
        style={
          rumble && edge
            ? { top: `${edge.top}px`, width: `${edge.width}px`, maxHeight: `${edge.maxHeight}px` }
            : box
              ? { width: `${box.width}px`, maxHeight: `${box.maxHeight}px` }
              : undefined
        }
      >
        {suddenDeath && <SuddenDeathCard sd={suddenDeath} />}
        {!rumble && suddenDeath?.flash && <SuddenDeathFlash sd={suddenDeath} />}
        {suddenDeath && <SuddenDeathClock sd={suddenDeath} />}
        {ruleBanner && <RuleBanner text={ruleBanner} />}
        <StageAlerts alerts={alerts} />
        {/* a mission's panel first (its warnings must never be clipped); then the kill feed. City Rumble keeps the kill
          feed in its left panel (RumbleHud); a standard match's is the rail's own list */}
        <div
          ref={combatRef}
          className="rail-combat"
          data-testid="rail-combat"
          style={combatMax !== null ? { maxHeight: `${combatMax}px` } : undefined}
        >
          <FieldGoal mission={mission} cue={fieldCue} />
          <RaidGoal raid={raid} />
          {!rumble && (
            <CampaignHealth campaign={campaign} enemies={enemies} mission={mission} feedback={bossFeedback} />
          )}
          <MissionPanel mission={mission} />
          {!rumble && !side && <KillFeed />}
        </div>
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.tone}${t.icon ? ' with-icon' : ''}`}
            data-testid="toast"
            role="status"
          >
            {t.icon && <StreakIcon kind={t.icon} size={18} />}
            {t.text}
          </div>
        ))}
        <StreakStatus streak={streak} alive={alive} />
        <div className="subtitle-slot" aria-live="polite">
          {showSubtitle && (
            <p
              key={subtitle.id}
              className={`subtitle${mode === 'large' ? ' large' : ''}${subtitle.urgent ? ' urgent' : ''}${subtitle.ambient ? ' ambient' : ''}`}
              data-testid="subtitle"
            >
              {subtitle.text}
            </p>
          )}
        </div>
      </div>
      {side && (
        <div
          className="hud-rail-side"
          data-testid="rail-side"
          style={{ width: `${side.width}px`, maxHeight: `${side.maxHeight}px` }}
        >
          <KillFeed />
        </div>
      )}
    </>
  );
}
