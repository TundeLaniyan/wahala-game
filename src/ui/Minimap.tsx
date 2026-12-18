import { useEffect, useRef } from 'react';
import { getArena } from '../sim';
import type { GameState } from '../sim';
import { playerCss } from '../assets/palette';
import { liveMatch } from '../app/session';
import { useGameStore } from '../app/store';
import { minimapCrop, minimapGeometry, minimapLayers, tileToMinimap } from './minimapModel';
import { discoveryFor } from './minimapDiscovery';
import type { MinimapDiscovery } from './minimapDiscovery';
import type { MinimapGeometry, MinimapJunction, MinimapMission } from './minimapModel';
import { rootSize } from '../platform/viewport';
import './Minimap.css';

/** Redraws per second (the board changes slowly; players move about 6 tiles a second). */
const FPS = 10;

const C = {
  block: '#5b5247',
  avenue: '#2b2926',
  hard: '#16130f',
  soft: '#8a7558',
  crushed: '#4a1d14',
  barricade: '#e0661c',
  outside: 'rgba(10, 8, 6, 0.62)',
  // a campaign mission: not discovered yet (decision CF7): flat, no streets or buildings
  unknown: '#0d0b09',
  warning: '#ff7a1a',
  soon: 'rgba(255, 122, 26, 0.38)',
  hazard: 'rgba(255, 60, 40, 0.75)',
  core: '#ffc61a',
  gen: '#0b0b0b',
  flame: '#ffb347',
  // campaign mission layer (same legend as the world markers: gold = do this, green = done, grey = not yet)
  nodeTarget: '#ffd23a',
  nodeDone: '#4dff88',
  nodeLocked: '#8d96a3',
  strike: '#ff2a1a',
  window: '#ffb300',
  reinforce: '#4aa8ff',
  bossShield: '#4aa8ff',
  bossExposed: '#ff3b1f',
};

/** The static board (ground, avenues, buildings) for one arena, drawn once (only the crop of a mission sector). */
function staticLayer(
  state: GameState,
  geo: MinimapGeometry,
  dpr: number,
  discovery: MinimapDiscovery | null,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(geo.width * dpr);
  c.height = Math.round(geo.height * dpr);
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const layout = getArena(state.arenaId).layout;
  const s = geo.cell;
  const outside = (x: number, y: number): boolean =>
    !!state.sector && !state.sector.rects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);
  for (let y = 0; y < geo.rows; y++) {
    for (let x = 0; x < geo.cols; x++) {
      const bx = geo.x0 + x;
      const by = geo.y0 + y;
      const ch = layout[by]?.[bx];
      if (discovery && !discovery.known(bx, by)) {
        g.fillStyle = C.unknown;
        g.fillRect(x * s, y * s, s, s);
        continue;
      }
      g.fillStyle = ch === '#' ? C.hard : ch === '=' ? C.avenue : C.block;
      g.fillRect(x * s, y * s, s, s);
      // a mission sector: the streets beyond the barricades are shown dimmed (not part of the mission)
      if (ch !== '#' && outside(bx, by)) {
        g.fillStyle = C.outside;
        g.fillRect(x * s, y * s, s, s);
      }
    }
  }
  return c;
}

function draw(
  g: CanvasRenderingContext2D,
  state: GameState,
  focusId: number,
  localId: number,
  geo: MinimapGeometry,
  base: HTMLCanvasElement,
  time: number,
  discovery: MinimapDiscovery | null,
): void {
  const s = geo.cell;
  const layout = getArena(state.arenaId).layout;
  const L = minimapLayers(
    state,
    layout,
    localId,
    focusId,
    8,
    discovery ? (x, y) => discovery.known(x, y) : undefined,
  );
  g.clearRect(0, 0, geo.width, geo.height);
  g.drawImage(base, 0, 0, geo.width, geo.height);
  const W = state.width;
  const tile = (i: number, color: string, inset = 0): void => {
    const x = (i % W) - geo.x0;
    const y = Math.floor(i / W) - geo.y0;
    if (x < 0 || y < 0 || x >= geo.cols || y >= geo.rows) return;
    g.fillStyle = color;
    g.fillRect(x * s + inset, y * s + inset, s - inset * 2, s - inset * 2);
  };
  for (const i of L.soft) tile(i, C.soft, s > 3 ? 1 : 0);
  for (const i of L.crushed) tile(i, C.crushed);
  for (const i of L.barricade) tile(i, C.barricade);
  for (const i of L.closingSoon) tile(i, C.soon);
  const blink = 0.55 + 0.45 * Math.sin(time * 10);
  g.globalAlpha = blink;
  for (const i of L.warning) tile(i, C.warning);
  for (const i of L.hazards) tile(i, C.hazard);
  g.globalAlpha = 1;
  if (L.core) {
    g.strokeStyle = C.core;
    g.lineWidth = 1.5;
    g.setLineDash([3, 2]);
    g.strokeRect(
      (L.core.x0 - geo.x0) * s + 0.75,
      (L.core.y0 - geo.y0) * s + 0.75,
      L.core.w * s - 1.5,
      L.core.h * s - 1.5,
    );
    g.setLineDash([]);
  }
  if (L.junction) drawJunction(g, L.junction, geo, time);
  if (L.mission) drawMission(g, L.mission, geo, W, time);
  for (const f of L.flames) {
    const p = tileToMinimap(geo, f.x, f.y);
    g.fillStyle = C.flame;
    g.fillRect(p.x - s / 2, p.y - s / 2, s, s);
  }
  for (const gen of L.generators) {
    const p = tileToMinimap(geo, gen.x, gen.y);
    g.fillStyle = '#ff3b2e';
    g.beginPath();
    g.arc(p.x, p.y, Math.max(1.6, s * 0.42), 0, Math.PI * 2);
    g.fill();
    g.fillStyle = C.gen;
    g.beginPath();
    g.arc(p.x, p.y, Math.max(0.9, s * 0.24), 0, Math.PI * 2);
    g.fill();
  }
  // the follow camera's rough field of view around whoever it follows (a campaign mission's framing shows more round
  // the fighter: about 9 tiles each side, 6.5 north and 5 south on a phone; docs/CAMPAIGN_CAMERA.md)
  const f = state.players[focusId];
  if (f?.alive) {
    const p = tileToMinimap(geo, f.x, f.y);
    g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    g.lineWidth = 1;
    if (discovery) g.strokeRect(p.x - 9 * s, p.y - 6.5 * s, 18 * s, 11.5 * s);
    else g.strokeRect(p.x - 6 * s, p.y - 4.5 * s, 12 * s, 8 * s);
  }
  for (const pl of L.players) {
    const p = tileToMinimap(geo, pl.x, pl.y);
    const r = pl.kind === 'rival' ? Math.max(1.6, s * 0.45) : Math.max(2.6, s * 0.75);
    // Team Rumble: dots take the team colour (Green / White) with a dark rim so white reads on the map
    g.fillStyle = playerCss(pl.slot, pl.team);
    g.beginPath();
    if (pl.relation === 'rival') {
      // a rival is a DIAMOND (an ally and you stay discs): the shape tells friend from foe without the colour
      const d = r * 1.25;
      g.moveTo(p.x, p.y - d);
      g.lineTo(p.x + d, p.y);
      g.lineTo(p.x, p.y + d);
      g.lineTo(p.x - d, p.y);
      g.closePath();
    } else g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    if (pl.team >= 0 && pl.kind === 'rival') {
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      g.stroke();
    }
    if (pl.kind !== 'rival') {
      g.lineWidth = pl.kind === 'local' ? 2 : 1.5;
      g.strokeStyle =
        pl.kind === 'local' ? (pl.team >= 0 ? '#ffc61a' : '#ffffff') : pl.team >= 0 ? '#ff4a2e' : '#ffc61a';
      g.stroke();
    }
  }
  if (L.mission?.boss) drawBoss(g, L.mission.boss, geo, time);
}

/** Hold the Junction: the zone as a rectangle in the holder's colour (dashed while contested, plain white when empty). */
function drawJunction(
  g: CanvasRenderingContext2D,
  j: MinimapJunction,
  geo: MinimapGeometry,
  time: number,
): void {
  const s = geo.cell;
  const [x0, y0, x1, y1] = j.zone;
  const x = (x0 - geo.x0) * s;
  const y = (y0 - geo.y0) * s;
  const w = (x1 - x0 + 1) * s;
  const h = (y1 - y0 + 1) * s;
  const held = j.holder >= 0;
  const colour = held ? playerCss(0, j.holder) : j.holder === -2 ? '#ff7a1a' : '#ffffff';
  g.save();
  g.globalAlpha = held ? 0.42 : 0.2;
  g.fillStyle = colour;
  g.fillRect(x, y, w, h);
  g.globalAlpha = 1;
  g.lineWidth = 2;
  g.strokeStyle = '#10151c';
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.2;
  g.strokeStyle = colour;
  // contested: marching dashes; held: solid; empty: fine dashes (three states that differ by pattern, not colour alone)
  g.setLineDash(j.holder === -2 ? [4, 3] : j.holder === -1 ? [2, 2] : []);
  g.lineDashOffset = j.holder === -2 ? -time * 12 : 0;
  g.strokeRect(x, y, w, h);
  g.restore();
}

/** Warning tiles (red strikes and convoys, amber rail lanes, blue reinforcements) and the objective nodes. */
function drawMission(
  g: CanvasRenderingContext2D,
  m: MinimapMission,
  geo: MinimapGeometry,
  boardWidth: number,
  time: number,
): void {
  const s = geo.cell;
  for (const w of m.warnings) {
    g.globalAlpha = w.urgent ? 0.55 + 0.45 * Math.sin(time * 18) ** 2 : 0.75;
    g.fillStyle = w.kind === 'window' ? C.window : w.kind === 'reinforce' ? C.reinforce : C.strike;
    for (const i of w.tiles)
      g.fillRect(((i % boardWidth) - geo.x0) * s, (Math.floor(i / boardWidth) - geo.y0) * s, s, s);
  }
  g.globalAlpha = 1;
  const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
  // the current objective last (on top), with a white halo: the one to walk to now
  const nodes = [...m.nodes].sort((a, b) => Number(a.current) - Number(b.current));
  for (const n of nodes) {
    const p = tileToMinimap(geo, n.x, n.y);
    const r = Math.max(
      3,
      s * (n.current ? 1.5 : n.kind === 'checkpoint' && n.state === 'locked' ? 0.8 : 1.15),
    );
    if (n.current) {
      g.strokeStyle = `rgba(255, 255, 255, ${0.55 + 0.45 * pulse})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, r + 3 + pulse * 3, 0, Math.PI * 2);
      g.stroke();
    }
    const color = n.state === 'done' ? C.nodeDone : n.state === 'locked' ? C.nodeLocked : C.nodeTarget;
    g.fillStyle = 'rgba(0, 0, 0, 0.8)';
    g.beginPath();
    g.arc(p.x, p.y, r + 1.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    if (n.press || n.kind === 'hold') g.rect(p.x - r, p.y - r, r * 2, r * 2);
    else g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    if (n.state === 'progress') {
      g.strokeStyle = C.nodeDone;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(p.x, p.y, r + 2.4, 0, Math.PI * 2);
      g.stroke();
    } else if (n.state === 'live' || n.state === 'idle') {
      g.strokeStyle = `rgba(255, 210, 58, ${0.35 + 0.5 * pulse})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(p.x, p.y, r + 1.5 + pulse * 2, 0, Math.PI * 2);
      g.stroke();
    }
  }
}

/** The boss: a ring round his dot, blue while shielded, flashing red when exposed. */
function drawBoss(
  g: CanvasRenderingContext2D,
  boss: NonNullable<MinimapMission['boss']>,
  geo: MinimapGeometry,
  time: number,
): void {
  const p = tileToMinimap(geo, boss.x, boss.y);
  const r = Math.max(4, geo.cell * 1.5);
  g.lineWidth = 2;
  g.strokeStyle =
    boss.mode === 'exposed'
      ? Math.sin(time * 12) > 0
        ? C.bossExposed
        : C.core
      : boss.mode === 'defeated'
        ? C.nodeDone
        : C.bossShield;
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.stroke();
}

/**
 * City Rumble minimap: the whole district at a glance (avenues, buildings, crates, the closing ring
 * and the safe core, live traffic lanes, everybody still standing, and the generators and flames
 * around whoever the camera follows). Drawn on a canvas at 10 fps from the live match.
 */
export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const compact = useGameStore((s) => s.touchCapable);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let base: HTMLCanvasElement | null = null;
    let baseKey = '';
    let geo: MinimapGeometry | null = null;
    const tick = (): void => {
      const live = liveMatch();
      if (!live) return;
      const { state, focusId, localId } = live;
      const view = rootSize();
      const short = view.height < 480;
      const maxW = short ? 130 : Math.min(230, view.width * 0.2);
      // a phone in landscape with a campaign mission: the dock under the map holds the objective, health and lives, which
      // must all fit above the action buttons, so the map is smaller there (docs/CAMPAIGN_INTEGRATION.md, mobile HUD fit)
      const maxH = short ? (state.mission ? (view.height < 400 ? 52 : 64) : 96) : 170;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      // a mission sector: the map shows its part of the district (docs/CAMPAIGN_SECTOR_AI.md)
      const crop = minimapCrop(state);
      const g2 = minimapGeometry(crop.cols, crop.rows, maxW, maxH, crop);
      // the cell is at least 2 px, so a tall board can still exceed the height: show it scaled down (smooth, not pixelated)
      const shrink = Math.min(1, maxH / g2.height);
      // a campaign mission: what the map has discovered so far (redrawn when it grows)
      const discovery = discoveryFor(state);
      discovery?.update(state, 0);
      const key = `${state.seed}:${state.arenaId}:${state.sector?.id ?? ''}:${g2.cell}:${dpr}:${shrink.toFixed(3)}:${discovery?.version ?? ''}`;
      if (key !== baseKey) {
        baseKey = key;
        geo = g2;
        base = staticLayer(state, g2, dpr, discovery);
        canvas.width = Math.round(g2.width * dpr);
        canvas.height = Math.round(g2.height * dpr);
        canvas.style.width = `${Math.round(g2.width * shrink)}px`;
        canvas.style.height = `${Math.round(g2.height * shrink)}px`;
        canvas.style.imageRendering = shrink < 1 ? 'auto' : '';
      }
      const g = canvas.getContext('2d');
      if (!g || !geo || !base) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(g, state, focusId, localId, geo, base, performance.now() / 1000, discovery);
    };
    tick();
    const id = window.setInterval(tick, 1000 / FPS);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className={`minimap${compact ? ' compact' : ''}`} data-testid="minimap">
      <canvas ref={ref} aria-label="City map" />
    </div>
  );
}
