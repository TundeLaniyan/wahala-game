import { Group, Sprite, SpriteMaterial, AdditiveBlending } from 'three';
import type { MeshBasicMaterial } from 'three';
import {
  DIR_VEC,
  addBlastPreview,
  addLiveFlames,
  applyDangerPriority,
  blastSafetyApplies,
  canThrow,
  emptyBlastTiles,
  spectatorLane,
  spectatorLanding,
} from '../../sim';
import type { Dir, TilePos, VehicleEntry } from '../../sim';
import { entryKey } from '../../sim';
import {
  chevronTexture,
  glowTexture,
  hazardHatchTexture,
  ringTexture,
  safeBlastTexture,
  tileGlowTexture,
} from '../textures';
import type { EntryOverlayModel, EntryPick } from '../types';
import { suddenDeathFloor } from './suddenDeathFrontLook';
import { TileOverlay } from './TileOverlay';
import type { FrameContext, View } from './types';

/** Rotation about Y that points the chevron texture (drawn pointing -Z) along a grid direction. */
export function chevronYaw(dir: Dir): number {
  return { up: 0, right: -Math.PI / 2, down: Math.PI, left: Math.PI / 2 }[dir];
}

function dirBetween(a: TilePos, b: TilePos): Dir {
  if (b.x > a.x) return 'right';
  if (b.x < a.x) return 'left';
  return b.y > a.y ? 'down' : 'up';
}

/**
 * Everything that WARNS the player or lets them choose: blast danger lanes, incoming vehicle
 * lanes, crush and spectator-throw telegraphs, and the vehicle-entry selection overlay.
 */
export class OverlayViews implements View {
  readonly group = new Group();
  // one instance per warned tile: room for a whole 49 x 35 Rumble board (radial blasts of 32 fighters plus
  // vehicle lanes and the closing city); past the capacity tiles would silently go unwarned
  private readonly fill = new TileOverlay(tileGlowTexture(), 2048, 7);
  private readonly chevrons = new TileOverlay(chevronTexture(), 300, 8);
  private readonly rings = new TileOverlay(ringTexture(), 260, 9);
  /**
   * A NIGHT raid only (decision NL15): the blast danger lanes as a saturated red, alpha-blended (an additive red over the
   * cold dark floor read pale magenta) and not tone-mapped, so a lane reads at full strength over the dark. Lit matches
   * never use it: their lanes are drawn exactly as before.
   */
  private readonly nightDanger = new TileOverlay(tileGlowTexture(), 512, 7, 0.046, false);
  /**
   * Team matches only (decisions TB1-TB3): the viewer-relative blast marking. A SAFE blast (a teammate's, friendly fire off)
   * is a steady emerald dashed tile; a DANGEROUS one keeps the red glow and gains a hazard hatch on top. Alpha-blended so
   * both read on a bright floor. Capacity: every tile a whole radial board of blasts can cover.
   */
  private readonly safeFill = new TileOverlay(safeBlastTexture(), 1024, 8, 0.047, false);
  private readonly dangerHatch = new TileOverlay(hazardHatchTexture(), 1024, 8, 0.048, false);
  private readonly gates: Sprite[] = [];
  private pickTargets: { key: string; kind: 'entry' | 'turn'; x: number; y: number }[] = [];
  private readonly projectiles = new Map<number, Sprite>();

  constructor() {
    // named so the browser tests can read what the real scene draws (e2e/team-blast.spec.ts)
    this.safeFill.mesh.name = 'blast-safe';
    this.dangerHatch.mesh.name = 'blast-hatch';
    this.fill.mesh.name = 'blast-fill';
    this.group.add(
      this.fill.mesh,
      this.chevrons.mesh,
      this.rings.mesh,
      this.nightDanger.mesh,
      this.safeFill.mesh,
      this.dangerHatch.mesh,
    );
    (this.nightDanger.mesh.material as MeshBasicMaterial).toneMapped = false;
    for (let i = 0; i < 4; i++) {
      const s = new Sprite(
        new SpriteMaterial({
          map: glowTexture(),
          color: 0xffb300,
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      );
      s.visible = false;
      s.renderOrder = 28;
      this.group.add(s);
      this.gates.push(s);
    }
  }

  update(ctx: FrameContext): void {
    const { state, time, alpha, layout, info } = ctx;
    this.fill.begin();
    this.nightDanger.begin();
    this.safeFill.begin();
    this.dangerHatch.begin();
    this.chevrons.begin();
    this.rings.begin();
    const wx = layout.wx;
    const wz = layout.wz;

    // --- blast danger lanes (generators about to explode, and remote ones faintly), seen from the local player's side
    // (decisions TB1-TB3): each generator of a chain is labelled by ITS owner through the sim's own damage rule, so a
    // teammate's blast is SAFE only where it genuinely cannot hurt the viewer, and a tile any dangerous blast covers is
    // always DANGEROUS. Outside a team match every blast is dangerous and the lanes are drawn exactly as before.
    const viewerId = info.localPlayerId;
    const teamed = blastSafetyApplies(state, viewerId);
    const blast = emptyBlastTiles();
    for (const g of state.generators) {
      // a thrown VEHICLE GENERATOR shows where it will land and what it will burn from the moment it is let go
      const thrown = g.vehicleBorne === true && g.mountedOn === undefined && g.flight !== null;
      if ((g.flight !== null && !thrown) || g.mountedOn !== undefined || g.mode === 'disabled') continue;
      let intensity: number;
      if (thrown) {
        const k = 1 - g.flight!.remaining / Math.max(1, g.flight!.total);
        intensity = 0.22 + 0.3 * k + 0.1 * Math.sin(time * 22);
        addBlastPreview(state, viewerId, g, intensity, blast);
        continue;
      }
      if (g.mode === 'timed') {
        const left = g.timer - alpha;
        if (left > 100) continue;
        intensity = 0.16 + 0.5 * (1 - Math.max(0, left) / 100);
        intensity *= 0.8 + 0.2 * Math.sin(time * (10 + (1 - left / 100) * 20));
      } else {
        intensity = g.timer < 240 ? 0.3 + 0.25 * Math.sin(time * 14) : 0.1;
      }
      addBlastPreview(state, viewerId, g, intensity, blast);
    }
    if (teamed) {
      addLiveFlames(state, viewerId, 0.55, blast);
      applyDangerPriority(blast);
    }
    for (const [idx, intensity] of blast.danger) {
      if (ctx.night) {
        this.nightDanger.push({
          x: wx(idx % state.width),
          z: wz(Math.floor(idx / state.width)),
          color: 0xff1c0c,
          intensity: Math.min(1, 0.72 + 0.45 * intensity),
          scale: 0.94,
        });
        continue;
      }
      this.fill.push({
        x: wx(idx % state.width),
        z: wz(Math.floor(idx / state.width)),
        color: 0xff3418,
        intensity,
        scale: 0.94,
      });
      if (teamed)
        this.dangerHatch.push({
          x: wx(idx % state.width),
          z: wz(Math.floor(idx / state.width)),
          color: 0xff4a1a,
          intensity: 0.7 + 0.3 * Math.min(1, intensity / 0.66),
          scale: 0.94,
        });
    }
    for (const idx of teamed ? blast.safe.keys() : []) {
      this.safeFill.push({
        x: wx(idx % state.width),
        z: wz(Math.floor(idx / state.width)),
        color: 0x2ee6a6,
        intensity: 0.9 + 0.1 * Math.sin(time * 3 + idx),
        scale: 0.94,
      });
    }

    // --- incoming vehicle lanes
    let gateIdx = 0;
    for (const v of state.vehicles) {
      if (v.phase !== 'warning') continue;
      const total = state.config.vehicles.entryWarnTicks;
      const k = 1 - Math.max(0, v.warnRemaining - alpha) / total;
      const urgent = k > 0.65;
      // a VEHICLE GENERATOR carrier's lane is pink, never the ram vehicles' amber / red
      const color = v.payload ? (urgent ? 0xff2f86 : 0xff9bd0) : urgent ? 0xff4a1a : 0xffc21a;
      v.route.forEach((t, i) => {
        const pulse = 0.5 + 0.5 * Math.sin(time * (urgent ? 22 : 12) - i * 0.8);
        this.fill.push({ x: wx(t.x), z: wz(t.y), color, intensity: 0.2 + 0.32 * pulse, scale: 0.97 });
        const next = v.route[i + 1] ?? t;
        const prev = v.route[i - 1] ?? t;
        const dir = i < v.route.length - 1 ? dirBetween(t, next) : dirBetween(prev, t);
        this.chevrons.push({
          x: wx(t.x),
          z: wz(t.y),
          color,
          intensity: 0.35 + 0.65 * pulse,
          rotY: chevronYaw(dir),
          scale: 0.72,
        });
      });
      const first = v.route[0]!;
      const second = v.route[1] ?? first;
      const gd = dirBetween(first, second);
      const gv = DIR_VEC[gd];
      const gate = this.gates[gateIdx++];
      if (gate) {
        gate.visible = true;
        gate.position.set(wx(first.x) - gv.dx * 0.55, 0.9, wz(first.y) - gv.dy * 0.55);
        const flash = 0.6 + 0.4 * Math.sin(time * 18);
        gate.scale.setScalar(1.4 + flash * 0.6);
        gate.material.opacity = flash;
      }
      this.rings.push({
        x: wx(first.x),
        z: wz(first.y),
        color: 0xffffff,
        intensity: 0.6 + 0.4 * Math.sin(time * 16),
        scale: 1.0 + 0.25 * Math.sin(time * 8),
      });
    }
    for (let i = gateIdx; i < this.gates.length; i++) this.gates[i]!.visible = false;

    // --- Wahala Crush warnings
    if (state.crush) {
      for (const c of state.crush.pending) {
        const total = state.config.crush.warnTicks;
        const k = 1 - Math.max(0, c.landTick - state.tick - alpha) / total;
        const x = wx(c.index % state.width);
        const z = wz(Math.floor(c.index / state.width));
        this.fill.push({
          x,
          z,
          color: 0xff2a2a,
          intensity: 0.28 + 0.54 * k * (0.7 + 0.3 * Math.sin(time * 24)),
          scale: 0.98,
        });
        this.rings.push({ x, z, color: 0xffcc33, intensity: 0.45 + 0.55 * k, scale: 1.7 - k * 0.9 });
        this.rings.push({
          x,
          z,
          color: 0xff3b1f,
          intensity: 0.5 + 0.5 * k,
          scale: Math.max(0.32, 0.95 - k * 0.55),
        });
      }
    }

    // --- Sudden Death TEST match: the blast warning over the floor and the front crossing it (state.config.suddenDeath.lab)
    for (const g of suddenDeathFloor(state, alpha, time)) {
      const x = wx(g.index % state.width);
      const z = wz(Math.floor(g.index / state.width));
      this.fill.push({ x, z, color: g.color, intensity: g.intensity, scale: 0.98 });
      if (g.edge) this.rings.push({ x, z, color: 0xfff2c0, intensity: g.intensity, scale: 1.25 });
    }

    // --- Mandatory endgame traps being telegraphed: strobing amber tile + a ring closing in until they go live
    const warn = state.config.hazards.endgameWarnTicks;
    for (const w of state.endgameTraps.warnings) {
      const k = 1 - Math.max(0, w.liveTick - state.tick - alpha) / warn;
      const x = wx(w.index % state.width);
      const z = wz(Math.floor(w.index / state.width));
      const oil = w.kind === 'oil';
      this.fill.push({
        x,
        z,
        color: oil ? 0xb04cff : 0xff8a00,
        intensity: 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(time * 18)),
        scale: 0.96,
      });
      this.rings.push({ x, z, color: 0xffd23a, intensity: 0.5 + 0.5 * k, scale: 1.9 - k * 1.3 });
    }

    // --- every live floor trap keeps a pulsing ring so it never reads as an ordinary stain: violet for oil and orange for a pothole,
    // the same colours the endgame trap warning uses, so the two traps tell apart before anyone steps on one. The ring is a
    // thin hint now; the slick / hole art itself (TrapViews) carries the read.
    for (const key in state.floorHazards) {
      const i = Number(key);
      const x = wx(i % state.width);
      const z = wz(Math.floor(i / state.width));
      const pulse = 0.5 + 0.5 * Math.sin(time * 5 + i);
      const oil = state.floorHazards[i] === 'oil';
      this.rings.push({
        x,
        z,
        color: oil ? 0xb04cff : 0xff8a1a,
        intensity: 0.26 + 0.2 * pulse,
        scale: 1.02 + 0.06 * pulse,
      });
    }

    // --- spectator throws
    const crowd = state.crowd;
    const seen = new Set<number>();
    if (crowd) {
      for (const t of crowd.throws) {
        seen.add(t.id);
        const total = state.config.crowd.warnTicks;
        const k = 1 - Math.max(0, t.landTick - state.tick - alpha) / total;
        const lethal = t.kind === 'firecracker';
        const color = lethal ? 0xff3030 : 0x40d0ff;
        const area = lethal
          ? [
              [0, 0],
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]
          : [[0, 0]];
        for (const [ox, oy] of area) {
          this.fill.push({
            x: wx(t.x + ox!),
            z: wz(t.y + oy!),
            color,
            intensity: 0.18 + 0.45 * k,
            scale: 0.95,
          });
        }
        this.rings.push({ x: wx(t.x), z: wz(t.y), color, intensity: 0.9, scale: 1.8 - k * 1.0 });
        let s = this.projectiles.get(t.id);
        if (!s) {
          s = new Sprite(
            new SpriteMaterial({
              map: glowTexture(),
              color: lethal ? 0xff5030 : 0x80e0ff,
              transparent: true,
              blending: AdditiveBlending,
              depthWrite: false,
            }),
          );
          s.renderOrder = 29;
          this.group.add(s);
          this.projectiles.set(t.id, s);
        }
        const height = 7 * (1 - k) * (1 - k) + 0.2;
        s.position.set(wx(t.x), height, wz(t.y));
        s.scale.setScalar(lethal ? 0.55 : 0.4);
      }
    }
    for (const [id, s] of this.projectiles) {
      if (!seen.has(id)) {
        this.group.remove(s);
        s.material.dispose();
        this.projectiles.delete(id);
      }
    }

    // --- Training Academy "go here" markers: a bright green tile, a ring breathing in and out and a ripple spreading out
    // from it. On a phone one tile is only about 18 px, so the tile fill is strong and the ripple is what the eye catches.
    for (const m of info.markers ?? []) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 4);
      const ripple = (time * 0.9) % 1;
      this.fill.push({
        x: wx(m.x),
        z: wz(m.y),
        color: 0x3dff8a,
        intensity: 0.38 + 0.22 * pulse,
        scale: 0.96,
      });
      this.rings.push({
        x: wx(m.x),
        z: wz(m.y),
        color: 0x9dffc4,
        intensity: 0.85 + 0.15 * pulse,
        scale: 0.85 + 0.2 * pulse,
      });
      this.rings.push({
        x: wx(m.x),
        z: wz(m.y),
        color: 0x3dff8a,
        intensity: 0.75 * (1 - ripple),
        scale: 1 + 0.9 * ripple,
      });
    }

    this.drawSideline(ctx);
    this.drawEntry(ctx, info.entryOverlay);
    this.fill.end();
    this.nightDanger.end();
    this.safeFill.end();
    this.dangerHatch.end();
    this.chevrons.end();
    this.rings.end();
  }

  /**
   * V2 sideline spectators (sim/systems/spectators.ts): a marker where each one stands on the lane outside
   * the board, the local spectator's aim (where a throw would land now), and every thrown generator's
   * landing tile, telegraphed until it lands.
   */
  private drawSideline(ctx: FrameContext): void {
    const { state, time, alpha, layout, info } = ctx;
    if (!state.config.spectator.enabled) return;
    const wx = layout.wx;
    const wz = layout.wz;
    const lane = spectatorLane(state);
    for (const p of state.players) {
      const s = p.spectator;
      if (p.alive || !s) continue;
      const t = lane[s.pos];
      if (!t) continue;
      const local = p.id === info.localPlayerId;
      const ready = canThrow(state, p);
      this.rings.push({
        x: wx(t.x),
        z: wz(t.y),
        color: local ? 0xffd23a : 0xc8c0b0,
        intensity: (local ? 0.75 : 0.4) + (ready ? 0.25 * Math.sin(time * 8) : 0),
        scale: local ? 1.0 : 0.8,
      });
      this.fill.push({
        x: wx(t.x),
        z: wz(t.y),
        color: local ? 0xffd23a : 0x9a948a,
        intensity: 0.22,
        scale: 0.7,
      });
      if (local && ready) {
        const aim = spectatorLanding(state, s.pos);
        if (aim) {
          const pulse = 0.5 + 0.5 * Math.sin(time * 6);
          this.fill.push({
            x: wx(aim.x),
            z: wz(aim.y),
            color: 0xffd23a,
            intensity: 0.18 + 0.14 * pulse,
            scale: 0.9,
          });
          this.rings.push({
            x: wx(aim.x),
            z: wz(aim.y),
            color: 0xffe680,
            intensity: 0.6,
            scale: 0.9 + 0.1 * pulse,
          });
        }
      }
    }
    for (const g of state.generators) {
      if (!g.fromSpectator || !g.flight) continue;
      const k = 1 - Math.max(0, g.flight.remaining - alpha) / Math.max(1, g.flight.total);
      const x = wx(g.x);
      const z = wz(g.y);
      this.fill.push({
        x,
        z,
        color: 0xff3a1a,
        intensity: 0.25 + 0.5 * k * (0.7 + 0.3 * Math.sin(time * 20)),
        scale: 0.96,
      });
      this.rings.push({ x, z, color: 0xff7a2a, intensity: 0.9, scale: 1.8 - k * 1.0 });
    }
  }

  private drawEntry(ctx: FrameContext, model: EntryOverlayModel | null): void {
    this.pickTargets = [];
    if (!model) return;
    const { time, layout } = ctx;
    const wx = layout.wx;
    const wz = layout.wz;
    if (model.stage === 'entry') {
      for (const e of model.entries) this.drawEntryMarker(ctx, e, entryKey(e) === model.focusKey);
    }
    if (model.route) {
      model.route.forEach((t, i) => {
        const next = model.route![i + 1] ?? t;
        const prev = model.route![i - 1] ?? t;
        const dir = i < model.route!.length - 1 ? dirBetween(t, next) : dirBetween(prev, t);
        const pulse = 0.5 + 0.5 * Math.sin(time * 8 - i * 0.7);
        this.fill.push({
          x: wx(t.x),
          z: wz(t.y),
          color: 0xffe14a,
          intensity: 0.16 + 0.12 * pulse,
          scale: 0.97,
        });
        this.chevrons.push({
          x: wx(t.x),
          z: wz(t.y),
          color: 0xfff3a0,
          intensity: 0.5 + 0.5 * pulse,
          rotY: chevronYaw(dir),
          scale: 0.6,
        });
      });
    }
    if (model.stage === 'turn') {
      for (const t of model.turns) {
        const focus = t.key === model.focusTurnKey;
        const v = DIR_VEC[t.dir];
        const pulse = 0.5 + 0.5 * Math.sin(time * 9);
        this.fill.push({
          x: wx(t.pos.x),
          z: wz(t.pos.y),
          color: focus ? 0xffffff : 0x40d0ff,
          intensity: focus ? 0.6 : 0.25 + 0.15 * pulse,
          scale: 0.9,
        });
        this.chevrons.push({
          x: wx(t.pos.x) + v.dx * 0.1,
          z: wz(t.pos.y) + v.dy * 0.1,
          color: focus ? 0xffffff : 0x40d0ff,
          intensity: focus ? 1 : 0.7 + 0.3 * pulse,
          rotY: chevronYaw(t.dir),
          scale: focus ? 0.95 : 0.65,
        });
        this.pickTargets.push({ key: t.key, kind: 'turn', x: t.pos.x, y: t.pos.y });
      }
    }
  }

  private drawEntryMarker(ctx: FrameContext, e: VehicleEntry, focus: boolean): void {
    const { time, layout } = ctx;
    const v = DIR_VEC[e.dir];
    const pulse = 0.5 + 0.5 * Math.sin(time * 6 + e.x + e.y);
    // Sit the arrow on the edge of the border tile facing outward so corner tiles can hold two.
    const cx = layout.wx(e.x) - v.dx * 0.26;
    const cz = layout.wz(e.y) - v.dy * 0.26;
    this.chevrons.push({
      x: cx,
      z: cz,
      color: focus ? 0xffffff : 0xffb300,
      intensity: focus ? 1 : 0.55 + 0.35 * pulse,
      rotY: chevronYaw(e.dir),
      scale: focus ? 0.98 : 0.62,
    });
    if (focus)
      this.rings.push({
        x: layout.wx(e.x),
        z: layout.wz(e.y),
        color: 0xffffff,
        intensity: 0.9,
        scale: 1.0 + 0.2 * pulse,
      });
    this.pickTargets.push({ key: entryKey(e), kind: 'entry', x: e.x - v.dx * 0.26, y: e.y - v.dy * 0.26 });
  }

  /** Nearest selectable marker to a fractional grid position (for tap / click selection). */
  pick(gx: number, gy: number): EntryPick | null {
    let best: { key: string; kind: 'entry' | 'turn' } | null = null;
    let bestD = 0.75;
    for (const t of this.pickTargets) {
      const d = Math.hypot(t.x - gx, t.y - gy);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  dispose(): void {
    this.fill.dispose();
    this.nightDanger.dispose();
    this.safeFill.dispose();
    this.dangerHatch.dispose();
    this.chevrons.dispose();
    this.rings.dispose();
    for (const s of this.gates) s.material.dispose();
    for (const s of this.projectiles.values()) s.material.dispose();
  }
}
