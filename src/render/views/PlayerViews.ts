import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  AdditiveBlending,
  MathUtils,
  Vector3,
} from 'three';
import type { Player, SimEvent } from '../../sim';
import { fighterIdentity } from '../../assets/fighterIdentity';
import { dedicatedModelOf, enemyLookOf } from '../../assets/enemyLooks';
import { lookById } from '../../assets/fighterLooks';
import { mindOf } from './enemyAwareness';
import type { EnemyLook } from '../../assets/enemyLooks';
import { applyEnemyKit, applyEnemyKitFallback } from '../assets/enemyKit';
import { SLOT_COLORS, TEAM_OUTLINE } from '../../assets/palette';
import { drawPickupIcon } from '../../assets/pickupIcons';
import { OKADA_SCALE, createPlayerModel, createRiggedPlayerModel } from '../assets/characters';
import { assets, releaseSkeletons } from '../assets/library';
import {
  ARMOUR_COLOR,
  createArmourVisual,
  createShieldBubble,
  hideArmourVisual,
  updateArmourVisual,
  updateShieldBubble,
} from './okadaShield';
import type { ArmourVisual } from './okadaShield';
import { addXray } from '../assets/xray';
import type { XrayHandle } from '../assets/xray';
import type { PlayerModel } from '../assets/characters';
import { CanvasTexture } from 'three';
import {
  allyMarkTexture,
  chevronTexture,
  dashedRingTexture,
  glowTexture,
  labelTexture,
  ringTexture,
  rivalMarkTexture,
  starTexture,
} from '../textures';
import type { ClipName } from '../assets/rigged';
import { lerpAngle, playerGridPos, toWorld, yawForDir } from './motion';
import { JOLT_SECONDS, joltOffset } from './damageModel';
import { bossDefeatPose } from './bossFeedback';
import { KNOCKDOWN_MAX_S, SLIP_MAX_S, slipHoldsLoop, slipLimbs, slipPose, slipWeight } from './slip';
import type { SlipKind, SlipState } from './slip';
import { TICK_RATE } from '../../sim';
import type { FrameContext, View } from './types';
import { playerMarkerMode } from '../playerMarker';
import { shownStanding, victoryTile } from './victoryPose';
import { YouMarker } from './youMarker';
import { addTeamKit, createProtectionRing, protectionBlink, teamColor } from './teamMarkings';

const DEATH_TIME = 1.7;

/**
 * The death clock of a newly created figure: null when the seat is alive; when it is already down (a raid wave not yet
 * on the board, an eliminated rival, a seat re-dressed when its on-demand model arrives) its death is long over, so it
 * starts hidden instead of replaying the tumble and the puff where nothing happened (in a night raid that would also
 * show where hidden enemies wait). Coming back still plays the appear effect (`revive`).
 */
export function initialDeadAt(alive: boolean): number | null {
  return alive ? null : -Infinity;
}
/** Characters are drawn tall and heroic so they read as active 3D characters, not board tokens. */
const SCALE = 1.85;
/** The seated Okada rider sits on the (enlarged) bike's seat: offsets in model metres. */
const RIDER_LIFT = -0.05;
const RIDER_BACK = -0.25;
/** Mount: the bike pops in under a hopping rider; dismount (shield spent): the rider hops clear. */
const MOUNT_TIME = 0.32;
const DISMOUNT_TIME = 0.42;

function easeOutBack(t: number): number {
  const c = 1.9;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

interface Visual {
  model: PlayerModel;
  ring: Mesh;
  shadow: Mesh;
  name: Sprite;
  marker: Sprite | null;
  /** Team matches: the ally (filled triangle) / rival (hollow diamond) mark over another fighter's head; null for the local seat and outside team matches. */
  relation: Sprite | null;
  /** Silhouette twins of the body (render/assets/xray.ts); null for a model without a rig. */
  xray: XrayHandle | null;
  /** The local human's identification tag (decision PI1); the original chevron above is the `original` style. */
  you: YouMarker | null;
  stars: Sprite[];
  curse: Sprite;
  voucher: Sprite;
  yaw: number;
  phase: number;
  deadAt: number | null;
  deathDir: Vector3;
  wasMounted: boolean;
  shield: Mesh;
  /** V2 Armour layer (shell + plate pips), workstream C. */
  armour: ArmourVisual;
  badge: Sprite;
  mountedAt: number;
  dismountedAt: number;
  dustAt: number;
  /** Last facing, so a sharp turn while running can kick up a puff of dust. */
  facing: Player['facing'];
  /** LOD: off screen this frame (follow camera only): no animation or matrix updates. */
  culled: boolean;
  /**
   * Created this frame: drawn once before the follow camera may cull it, so its skeleton and shaders are set up while
   * the match loads (a seat re-dressed when its on-demand model arrives would otherwise first draw mid-play on screen).
   */
  fresh: boolean;
  /** LOD: animation time skipped while off screen, applied when the player comes back into view. */
  catchUp: number;
  /** V2 respawn modes: blinking ring while spawn protection lasts. */
  protect: Mesh;
  /** A floor trap just got this fighter (stamped with render time on the next frame) / the slip in progress. */
  slipPending: SlipKind | null;
  slip: SlipState | null;
  /** Render time of the next skid puff while sliding on oil. */
  skidAt: number;
  /** Campaign hit flinch (damage feedback, `jolt`): stamped with render time on the next frame, then plays out. */
  joltPending: { dx: number; dz: number; amount: number } | null;
  jolt: { dx: number; dz: number; amount: number; at: number } | null;
  /** Campaign enemy variant drawn (null = an identity kit); a seat whose variant changes is rebuilt. */
  look: EnemyLook['variant'] | null;
  /** The dedicated model drawn (`char_<id>.glb`), or null for the temporary look; a seat whose model arrives is rebuilt. */
  dedicated: string | null;
  /** The outfit look drawn, or null; a changed look dresses the seat again. */
  skin: string | null;
  /** Silhouette scale of the look (1 = the cast's size). */
  scale: number;
  /** Lieutenants and bosses: the gold leader ring (null for everyone else). */
  leader: Mesh | null;
}

const flat = new PlaneGeometry(1, 1);
let voucherTex: CanvasTexture | null = null;
let okadaTex: CanvasTexture | null = null;

/** Which outfit looks to draw (assets/fighterLooks.ts). */
export interface Wardrobe {
  local(): string | null;
  seats: ReadonlyMap<number, string>;
}

export class PlayerViews implements View {
  readonly group = new Group();
  private readonly visuals = new Map<number, Visual>();
  /** Team of each player id (Team Rumble), for the end-of-match celebration. */
  private readonly teams = new Map<number, number>();

  /**
   * The local fighter's crowd silhouette (quality ladder, LIVE; decision PIV2): shown where rivals hide the fighter you
   * control. Set by the renderer from the profile; a seat built later starts with the current value.
   */
  private crowdSilhouette = true;

  setCrowdSilhouette(on: boolean): void {
    this.crowdSilhouette = on;
    for (const v of this.visuals.values()) v.xray?.setCrowd(on);
  }

  /** Debug / tests: the crowd silhouette twins of the local fighter (built, and how many are drawn now). */
  debugCrowdSilhouette(): { built: number; shown: number } {
    let built = 0;
    let shown = 0;
    for (const v of this.visuals.values()) {
      for (const c of v.xray?.crowd ?? []) {
        built++;
        if (c.visible && !v.culled && v.model.root.visible) shown++;
      }
    }
    return { built, shown };
  }

  /** Debug / tests: the clip a seat is playing and the slip kind drawn now (null when none). */
  debugRig(id: number): { clip: ClipName | null; slip: SlipKind | null; skin: string | null } | null {
    const v = this.visuals.get(id);
    return v
      ? { clip: v.model.rigged?.current ?? null, slip: v.slip?.kind ?? v.slipPending, skin: v.skin }
      : null;
  }

  /** The sim's pothole daze in seconds (the stumble clip is stretched to it); stamped every frame. */
  private dazeSeconds = 0.6;

  /** Fighters whose current attack already swung at the press (`punchSwing`), until it resolves. */
  private readonly swungAt = new Set<number>();

  /** Triggers one-shot animations from simulation events. */
  onEvents(events: readonly SimEvent[]): void {
    const play = (id: number, clip: ClipName): void => this.visuals.get(id)?.model.rigged?.playOnce(clip);
    for (const e of events) {
      if (e.type === 'generatorPlaced') play(e.ownerId, 'Place');
      else if (e.type === 'generatorThrown') play(e.playerId, 'Throw');
      // (a swing already drawn at the press by `punchSwing` is not restarted when it connects)
      else if (e.type === 'skillUsed') {
        if (!this.swungAt.has(e.playerId)) play(e.playerId, e.skill === 'daze' ? 'Kick' : 'Push');
      }
      // the combat pilot: every accepted punch swings at once, at the press (decision CP4)
      else if (e.type === 'punchSwing') {
        this.visuals.get(e.playerId)?.model.rigged?.playOnce('Push', 0.03, 1.6);
        this.swungAt.add(e.playerId);
      } else if (e.type === 'attackResolved') this.swungAt.delete(e.playerId);
      // V2 contact abilities: a kick swings the leg, a disarm crouches over the generator (the punch
      // already plays Throw through its generatorThrown event; walking through needs no gesture)
      else if (e.type === 'contactUsed' && e.ability === 'kick') play(e.playerId, 'Kick');
      else if (e.type === 'contactUsed' && e.ability === 'disarm') play(e.playerId, 'Place');
      else if (e.type === 'playerPushed') play(e.playerId, 'Stumble');
      // a dedicated enemy model points at what it noticed (a generator, the human): never cuts a wind-up or a flinch
      else if (e.type === 'enemyCue' && (e.cue === 'alert' || e.cue === 'investigate'))
        this.visuals.get(e.playerId)?.model.rigged?.playCue('Alert');
      // campaign: a hit that took health flinches (a dazed fighter already has the Dazed pose from the sim state);
      // a thrower winds up (the launch cue is drawn by ProjectileViews)
      else if (e.type === 'campaignHit' && e.result === 'damaged') play(e.victimId, 'Stumble');
      else if (e.type === 'projectileLaunched') play(e.ownerId, 'Throw');
      else if (e.type === 'knockdownHit') {
        // hit on the head: down flat for the sim's whole knockdown
        const v = this.visuals.get(e.playerId);
        if (v) v.slipPending = 'knockdown';
        play(e.playerId, 'Stumble');
      } else if (e.type === 'hazardTriggered') {
        // a floor trap got them: the stumble clip plus a fall that lasts as long as the sim's slide / daze
        const v = this.visuals.get(e.playerId);
        if (v) v.slipPending = e.kind;
        // a pothole trips them: the stumble clip lasts exactly as long as the sim's daze. A slide on oil plays no clip at
        // all: the legs are posed by the slip itself (`slipLimbs`), a one-shot would fight it and the run loop is held off
        if (e.kind === 'pothole') v?.model.rigged?.playOnceOver('Stumble', this.dazeSeconds);
      } else if (e.type === 'matchEnded') {
        const r = e.result;
        for (const [id, v] of this.visuals) {
          if (r.kind === 'win') v.model.rigged?.setLoop(id === r.winnerId ? 'Win' : 'Lose');
          else if (r.kind === 'teamWin')
            v.model.rigged?.setLoop(this.teams.get(id) === r.team ? 'Win' : 'Lose');
          else v.model.rigged?.setLoop('Lose');
        }
      }
    }
  }

  /** A one-shot that lasts `seconds` (the combat pilot's enemy wind-ups: the blow lands as the clip ends). */
  playOver(id: number, clip: ClipName, seconds: number): void {
    this.visuals.get(id)?.model.rigged?.playOnceOver(clip, seconds);
  }

  /**
   * Damage feedback: a quick shove of the drawn body along (dx, dz) that settles in `JOLT_SECONDS`. Visual only (the
   * sim's knockback is a real displacement and is drawn by the step interpolation); 0 amount does nothing, which is how
   * reduced motion switches it off.
   */
  jolt(id: number, dx: number, dz: number, amount: number): void {
    const v = this.visuals.get(id);
    if (v && amount > 0) v.joltPending = { dx, dz, amount };
  }

  update(ctx: FrameContext): void {
    this.dazeSeconds = ctx.state.config.hazards.potholeStumbleTicks / TICK_RATE;
    for (const p of ctx.state.players) {
      let v = this.visuals.get(p.id);
      // an on-demand character model this seat wants is requested once; the seat is dressed again when it arrives
      const want = this.wantedModel(p);
      // a seat given a different enemy variant (or none) after it was drawn, or whose dedicated model has just loaded: dress it again
      const skin = this.skinOf(p, ctx.info.localPlayerId);
      if (v && (v.look !== (enemyLookOf(p)?.variant ?? null) || v.dedicated !== want || v.skin !== skin)) {
        this.destroy(v);
        v = undefined;
      }
      if (!v) {
        v = this.create(p, ctx);
        this.visuals.set(p.id, v);
      }
      if (this.cull(ctx, p, v)) continue;
      this.pose(ctx, p, v);
    }
  }

  /** The outfit look the player asked for: the local fighter's (a getter), and other seats' when a server provides them. */
  private wardrobe: Wardrobe = { local: () => null, seats: new Map() };

  setWardrobe(wardrobe: Wardrobe): void {
    this.wardrobe = wardrobe;
  }

  /** The look this seat is drawn in: a hero's own look only, never on an enemy or boss (cosmetic, render only). */
  private skinOf(p: Player, localId: number): string | null {
    const id = p.id === localId && !p.isBot ? this.wardrobe.local() : (this.wardrobe.seats.get(p.id) ?? null);
    if (id === null || enemyLookOf(p) || dedicatedModelOf(p)) return null;
    return lookById(id)?.fighter === p.characterId ? id : null;
  }

  private readonly requested = new Set<string>();

  /** The dedicated model this seat should be drawn with now (loaded), requesting it first when it is bundled but not yet loaded. */
  private wantedModel(p: Player): string | null {
    const id = dedicatedModelOf(p);
    if (!id) return null;
    const key = `char_${id}`;
    if (assets.has(key)) return id;
    if (!this.requested.has(key) && assets.canEnsure(key)) {
      this.requested.add(key);
      void assets.ensure([key]);
    }
    return null;
  }

  /**
   * LOD for the follow camera (City Rumble: up to 32 skinned characters on a 41 x 31 board): a living
   * player outside the view is hidden and skips its animation mixer and its matrix updates; the skipped
   * time is replayed in one step when it comes back. The fixed whole-arena camera never culls, so the
   * standard look is unchanged.
   */
  private cull(ctx: FrameContext, p: Player, v: Visual): boolean {
    const inView = ctx.inView;
    let off = false;
    if (inView && p.alive && !v.fresh) {
      const pos = playerGridPos(p, ctx.alpha);
      off = !inView(ctx.layout.wx(pos.x), ctx.layout.wz(pos.y), 2.4);
    }
    v.fresh = false;
    // a night raid: an enemy the dark hides is drawn like one off screen (model, ring, name, marks; decision NL7)
    if (!off && p.alive && ctx.night?.concealed(p)) off = true;
    if (off) {
      if (!v.culled) {
        v.culled = true;
        v.model.root.visible = false;
        v.model.root.matrixWorldAutoUpdate = false;
        for (const o of [
          v.ring,
          v.shadow,
          v.name,
          v.curse,
          v.voucher,
          v.shield,
          v.badge,
          v.protect,
          ...v.stars,
        ])
          o.visible = false;
        hideArmourVisual(v.armour, true);
        if (v.marker) v.marker.visible = false;
        if (v.relation) v.relation.visible = false;
        v.you?.hide();
      }
      v.catchUp = Math.min(1, v.catchUp + ctx.dt);
      return true;
    }
    if (v.culled) {
      v.culled = false;
      v.model.root.matrixWorldAutoUpdate = true;
      v.ring.visible = true;
      v.shadow.visible = true;
    }
    return false;
  }

  /** Removes a visual from the scene (a seat being dressed again). */
  private destroy(v: Visual): void {
    // the old body's skeleton owns a bone texture on the GPU: the renderer releases skeletons only of what is still in
    // the scene when the match unloads, so a seat re-dressed mid-match (its on-demand model arrived) must free it here
    releaseSkeletons(v.model.root);
    this.group.remove(
      v.model.root,
      v.ring,
      v.shadow,
      v.name,
      v.curse,
      v.voucher,
      v.shield,
      v.badge,
      v.armour.group,
      v.protect,
    );
    if (v.marker) this.group.remove(v.marker);
    if (v.relation) this.group.remove(v.relation);
    if (v.you) this.group.remove(v.you.tag, v.you.ground);
    for (const s of v.stars) this.group.remove(s);
  }

  private create(p: Player, ctx: FrameContext): Visual {
    // campaign enemies are dressed by variant (decision SV4): a rig, a palette, headwear and props
    const look = enemyLookOf(p);
    // a variant with a dedicated, fully dressed model uses it when the file loaded; otherwise (file missing or failed,
    // or `?legacyEnemies`) it keeps the rig + kit look below: the safe fallback
    const dedicated = this.wantedModel(p);
    const modelId =
      dedicated ??
      (look?.rig && assets.has(`char_${look.rig}`)
        ? look.rig
        : !look && p.slot === 3 && assets.has('char_areaBoss')
          ? 'areaBoss'
          : p.characterId);
    // Team Deathmatch: the team colours are the kit; the per-slot jersey hue would fight them (a purple White
    // team), so teammates keep the character's own look and differ by their headwear shape only
    const base = fighterIdentity(p.slot);
    const teamKit =
      p.team >= 0 ? { ...base, hueShift: 0, hueIndex: 0, headwearColor: teamColor(p.team) } : base;
    const identity =
      look || dedicated ? { ...base, hueShift: 0, hueIndex: 0, headwear: 'none' as const } : teamKit;
    const skin = this.skinOf(p, ctx.info.localPlayerId);
    const model =
      createRiggedPlayerModel(modelId, p.id * 0.37, identity, modelId === p.characterId ? skin : null) ??
      createPlayerModel(p.characterId, identity);
    if (look && model.rigged && !dedicated) applyEnemyKit(model.rigged.body, modelId, look);
    else if (look && !model.rigged) applyEnemyKitFallback(model.head, look);
    // Team Rumble: the team colour replaces the slot colour on the ring, the silhouette, the marker and
    // the name tag, and the character wears the team kit (jersey band and armbands)
    const slot = p.team >= 0 ? teamColor(p.team) : SLOT_COLORS[p.slot % SLOT_COLORS.length]!;
    this.teams.set(p.id, p.team);
    if (p.team >= 0) addTeamKit(model, p.team);
    const xray = model.rigged
      ? addXray(model.rigged.body, slot, { local: p.id === ctx.info.localPlayerId })
      : null;
    xray?.setCrowd(this.crowdSilhouette);
    const ring = new Mesh(
      flat,
      new MeshBasicMaterial({
        map: ringTexture(),
        color: slot,
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(0.96);
    ring.renderOrder = 4;
    if (p.team >= 0) {
      // every team ring has a dark outline under it, so the white team reads on a pale floor
      const outline = new Mesh(
        flat,
        new MeshBasicMaterial({
          map: ringTexture(),
          color: TEAM_OUTLINE,
          transparent: true,
          depthWrite: false,
          opacity: 0.95,
        }),
      );
      outline.scale.setScalar(1.1);
      outline.position.z = -0.002;
      outline.renderOrder = 3;
      ring.add(outline);
    }
    const shadow = new Mesh(
      flat,
      new MeshBasicMaterial({
        map: glowTexture(),
        color: 0x000000,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.setScalar(0.84);
    shadow.renderOrder = 3;
    const name = new Sprite(
      new SpriteMaterial({
        map: labelTexture(
          p.name,
          p.team >= 0 ? `#${slot.toString(16).padStart(6, '0')}` : '#ffffff',
          'bold 42px system-ui, sans-serif',
        ),
        transparent: true,
        depthTest: false,
      }),
    );
    name.scale.set(1.22, 0.45, 1);
    name.renderOrder = 31;
    let marker: Sprite | null = null;
    let you: YouMarker | null = null;
    if (p.id === ctx.info.localPlayerId) {
      you = new YouMarker(this.group, slot);
      marker = new Sprite(
        new SpriteMaterial({ map: chevronTexture(), color: slot, transparent: true, depthTest: false }),
      );
      marker.material.rotation = Math.PI;
      marker.scale.set(0.48, 0.48, 1);
      marker.renderOrder = 32;
      this.group.add(marker);
    }
    // viewer-relative team mark (decision TC6): the SHAPE says ally or rival, the tint says which team
    let relation: Sprite | null = null;
    const viewerTeam = ctx.state.players[ctx.info.localPlayerId]?.team ?? -1;
    if (p.team >= 0 && viewerTeam >= 0 && p.id !== ctx.info.localPlayerId) {
      const ally = p.team === viewerTeam;
      relation = new Sprite(
        new SpriteMaterial({
          map: ally ? allyMarkTexture() : rivalMarkTexture(),
          color: slot,
          transparent: true,
          depthTest: false,
        }),
      );
      relation.scale.set(ally ? 0.4 : 0.44, ally ? 0.4 : 0.44, 1);
      relation.renderOrder = 34;
      this.group.add(relation);
      if (!ally) (ring.material as MeshBasicMaterial).map = dashedRingTexture();
    }
    const stars = [0, 1, 2].map(() => {
      const s = new Sprite(new SpriteMaterial({ map: starTexture(), transparent: true, depthTest: false }));
      s.scale.set(0.2, 0.2, 1);
      s.renderOrder = 33;
      s.visible = false;
      this.group.add(s);
      return s;
    });
    const curse = new Sprite(
      new SpriteMaterial({
        map: glowTexture(),
        color: 0x9b30ff,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    curse.scale.set(1.3, 1.3, 1);
    curse.visible = false;
    voucherTex ??= new CanvasTexture(drawPickupIcon('voucher', 64));
    const voucher = new Sprite(new SpriteMaterial({ map: voucherTex, transparent: true, depthTest: false }));
    voucher.scale.set(0.38, 0.38, 1);
    voucher.renderOrder = 33;
    voucher.visible = false;
    const shield = createShieldBubble();
    okadaTex ??= new CanvasTexture(drawPickupIcon('okada', 64));
    const badge = new Sprite(new SpriteMaterial({ map: okadaTex, transparent: true, depthTest: false }));
    badge.scale.set(0.36, 0.36, 1);
    badge.renderOrder = 33;
    badge.visible = false;
    const armour = createArmourVisual();
    const protect = createProtectionRing();
    let leader: Mesh | null = null;
    if (look?.leader) {
      // a lieutenant / boss: a wider gold ring round its own, so the leader of a group reads at a glance
      leader = new Mesh(
        flat,
        new MeshBasicMaterial({
          map: ringTexture(),
          color: 0xffc23a,
          transparent: true,
          depthWrite: false,
          opacity: 0.95,
        }),
      );
      leader.scale.setScalar(1.45);
      leader.position.z = -0.003;
      leader.renderOrder = 3;
      ring.add(leader);
    }
    this.group.add(model.root, ring, shadow, name, curse, voucher, shield, badge, armour.group, protect);
    return {
      model,
      ring,
      shadow,
      name,
      marker,
      relation,
      xray,
      you,
      stars,
      curse,
      voucher,
      yaw: 0,
      phase: Math.random() * 6,
      deadAt: initialDeadAt(p.alive),
      deathDir: new Vector3(0, 0, 1),
      wasMounted: false,
      shield,
      armour,
      badge,
      mountedAt: -10,
      dismountedAt: -10,
      dustAt: 0,
      facing: p.facing,
      culled: false,
      fresh: true,
      catchUp: 0,
      protect,
      slipPending: null,
      slip: null,
      skidAt: 0,
      joltPending: null,
      jolt: null,
      look: look?.variant ?? null,
      dedicated,
      skin,
      scale: dedicated ? 1 : (look?.scale ?? 1),
      leader,
    };
  }

  private pose(ctx: FrameContext, p: Player, v: Visual): void {
    const { state, time, alpha, layout, dt } = ctx;
    // a winner who is down when the match ends is drawn standing in the victory pose (decision SU2): the result must not
    // contradict the picture. Presentation only: the simulation keeps them down.
    const stand = !p.alive && shownStanding(state, p);
    const pos = stand ? { ...victoryTile(state, p), moving: false } : playerGridPos(p, alpha);
    const w = toWorld(layout, pos.x, pos.y);
    const m = v.model;

    if (!p.alive && !stand) {
      v.slip = null;
      v.slipPending = null;
      m.root.rotation.order = 'XYZ';
      this.poseDead(ctx, p, v, w);
      return;
    }
    if (v.deadAt !== null) this.revive(ctx, v, w);
    if (stand) m.rigged?.setLoop('Win', 0.12);

    const facing = stand ? 'down' : p.facing; // toward the camera
    const face = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] }[facing];
    // a sharp turn while running plants the feet: a small scuff of dust sells the direction change
    if (p.facing !== v.facing && pos.moving && !p.mounted) ctx.fx.dust(pos.x, pos.y, 2, 0.32);
    v.facing = p.facing;
    v.yaw = lerpAngle(v.yaw, yawForDir(face[0]!, face[1]!), Math.min(1, dt * 16));
    m.root.position.set(w.x, 0, w.z);
    if (v.joltPending) {
      v.jolt = { ...v.joltPending, at: time };
      v.joltPending = null;
    }
    if (v.jolt) {
      const t = time - v.jolt.at;
      if (t >= JOLT_SECONDS) v.jolt = null;
      else {
        const off = joltOffset(v.jolt.amount, t);
        m.root.position.x += v.jolt.dx * off;
        m.root.position.z += v.jolt.dz * off;
      }
    }
    m.root.rotation.set(0, v.yaw, 0);
    m.root.scale.setScalar((m.rigged ? 1 : SCALE) * v.scale);
    m.root.visible = true;

    // a fighter slipping on oil or tripping on a pothole is still being CARRIED by the sim (the slide, the step), but must
    // not run: the run clip stays off for the whole fall (see slipHoldsLoop)
    const slipping = slipHoldsLoop(v.slip, v.slipPending, p.slide !== null);
    const moving = pos.moving && state.match.phase !== 'ended' && !slipping;
    const speed = moving ? 1 / Math.max(0.05, p.stepTotal / 60) : 0;
    v.phase += dt * (moving ? 7 + speed * 1.6 : 0);
    const swing = moving ? Math.sin(v.phase * 2) * 0.75 : Math.sin(time * 2 + p.id) * 0.03;
    const bob = moving ? Math.abs(Math.sin(v.phase * 2)) * 0.045 : Math.sin(time * 2.4 + p.id) * 0.012;
    m.bike.visible = p.mounted;
    // stamp mount/dismount before animating so the first mounted frame already starts the pop
    if (p.mounted && !v.wasMounted) v.mountedAt = time;
    if (!p.mounted && v.wasMounted) v.dismountedAt = time;
    if (m.rigged) this.animate(ctx, p, v, moving, speed);
    else this.poseProcedural(ctx, p, v, moving, swing, bob);
    this.applySlip(ctx, p, v);
    this.decorate(ctx, p, v, w);
  }

  /**
   * Floor-trap fall: tilts the whole body (about its feet) while the sim says the fighter is sliding on oil or
   * dazed by a pothole, then eases back upright. Derived from sim state only.
   */
  private applySlip(ctx: FrameContext, p: Player, v: Visual): void {
    const root = v.model.root;
    if (v.slipPending) {
      v.slip = { kind: v.slipPending, start: ctx.time, endedAt: null, holdUntil: ctx.time };
      v.slipPending = null;
    }
    const s = v.slip;
    if (!s) {
      v.model.rigged?.setLimbPose(null);
      return;
    }
    const { state } = ctx;
    // oil: down while the sim has the fighter sliding, plus the last slid tile (the sim clears `slide` as
    // that tile's step begins); pothole: down for the sim's daze
    if (p.slide !== null) s.holdUntil = ctx.time + p.stepTotal / TICK_RATE + 0.04;
    const fallen =
      s.kind === 'oil'
        ? ctx.time <= s.holdUntil
        : s.kind === 'knockdown'
          ? state.tick < p.knockedUntil
          : state.tick < p.dazedUntil;
    const limit = s.kind === 'knockdown' ? KNOCKDOWN_MAX_S : SLIP_MAX_S;
    const pose = slipPose(s, ctx.time, fallen && ctx.time - s.start < limit);
    if (pose.done) {
      v.slip = null;
      v.model.rigged?.setLimbPose(null);
      root.rotation.order = 'XYZ';
      root.rotation.set(0, v.yaw, 0);
      return;
    }
    // the limbs flail / catch on top of the clip (the skeleton's own pose, not a wall-clock animation: weight and time come
    // from the same render clock as the tilt, so the sim's slide and daze decide how long it lasts)
    v.model.rigged?.setLimbPose(slipLimbs(s.kind, ctx.time - s.start, slipWeight(s, ctx.time)));
    // oil: grit and a smear kicked up behind the heels while the sim has them sliding
    if (s.kind === 'oil' && p.slide !== null && ctx.time >= v.skidAt) {
      v.skidAt = ctx.time + 0.08;
      const d = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] }[p.slide.dir];
      const pos = playerGridPos(p, ctx.alpha);
      ctx.fx.skid(pos.x, pos.y, d[0]!, d[1]!);
    }
    root.rotation.order = 'YXZ'; // yaw first, then lean about the body's own X axis
    root.rotation.set(pose.pitch, v.yaw, pose.roll);
    root.position.y += pose.lift;
  }

  private animate(ctx: FrameContext, p: Player, v: Visual, moving: boolean, speed: number): void {
    const r = v.model.rigged!;
    const { state, dt } = ctx;
    const ended = state.match.phase === 'ended';
    const dazed = state.tick < p.dazedUntil;
    let clip: ClipName = 'Idle';
    if (p.mounted) clip = 'Ride';
    else if (dazed) clip = 'Dazed';
    else if (moving) {
      // patrol (and walking back to the post) is a strut on a dedicated enemy model; a chase is the full run
      const mind = mindOf(state, p.id);
      const calm = mind === 'patrol' || mind === 'watch' || mind === 'return';
      clip = p.carrying ? 'RunCarry' : calm && r.has('Walk') ? 'Walk' : 'Run';
    } else if (p.carrying) clip = 'IdleCarry';
    else if (state.match.phase === 'countdown') clip = 'Idle';
    if (!ended) r.setLoop(clip, 0.12, moving ? MathUtils.clamp(speed * 0.52, 0.8, 1.7) : 1);
    v.model.rig.position.y = 0;
    const tm = ctx.time - v.mountedAt;
    const td = ctx.time - v.dismountedAt;
    let hop = 0;
    if (p.mounted && tm < MOUNT_TIME) hop = Math.sin((Math.PI * tm) / MOUNT_TIME) * 0.32;
    else if (!p.mounted && td < DISMOUNT_TIME) hop = Math.sin((Math.PI * td) / DISMOUNT_TIME) * 0.42;
    r.body.position.y = (p.mounted ? RIDER_LIFT : 0) + hop;
    r.body.position.z = p.mounted ? RIDER_BACK * Math.min(1, tm / MOUNT_TIME) : 0;
    const bike = v.model.bike.children[0];
    if (bike && v.model.bikeWheels.length > 0)
      bike.scale.setScalar(
        OKADA_SCALE * (p.mounted ? 0.5 + 0.5 * easeOutBack(Math.min(1, tm / MOUNT_TIME)) : 1),
      );
    if (p.mounted && moving) {
      for (const w of v.model.bikeWheels) w.rotation.x += dt * speed * 9;
      // kicked-up dust behind the bike sells the extra speed
      if (ctx.time > v.dustAt) {
        v.dustAt = ctx.time + 0.09;
        const pos = playerGridPos(p, ctx.alpha);
        const back = { right: [-1, 0], left: [1, 0], up: [0, 1], down: [0, -1] }[p.facing];
        ctx.fx.dust(pos.x + back[0]! * 0.45, pos.y + back[1]! * 0.45, 1, 0.42);
      }
    }
    r.update(dt + v.catchUp);
    v.catchUp = 0;
  }

  private poseProcedural(
    ctx: FrameContext,
    p: Player,
    v: Visual,
    moving: boolean,
    swing: number,
    bob: number,
  ): void {
    const { time } = ctx;
    const m = v.model;
    const carrying = p.carrying !== null;
    const mounted = p.mounted;
    m.rig.position.y = mounted ? 0.2 + bob * 0.3 : bob;
    m.legL.rotation.x = mounted ? -1.15 : swing;
    m.legR.rotation.x = mounted ? -1.15 : -swing;
    m.armL.rotation.x = carrying ? -2.8 : mounted ? -1.2 : -swing * 0.8;
    m.armR.rotation.x = carrying ? -2.8 : mounted ? -1.2 : swing * 0.8;
    m.armL.rotation.z = carrying ? 0.15 : 0.04;
    m.armR.rotation.z = carrying ? -0.15 : -0.04;
    m.torso.rotation.x = moving ? 0.1 : 0;
    m.head.rotation.z = Math.sin(time * 1.7 + p.id) * 0.03;
  }

  private decorate(ctx: FrameContext, p: Player, v: Visual, w: Vector3): void {
    const { state, time, fx } = ctx;
    const mounted = p.mounted;

    // Okada breaks apart comically the moment protection is spent.
    if (v.wasMounted && !mounted) {
      fx.wreck(w.x, 0.4, w.z, [
        [0.83, 0.15, 0.17],
        [0.1, 0.1, 0.1],
        [0.8, 0.8, 0.82],
      ]);
      fx.shockwave(w.x, w.z, 1.6, 0xffd54a);
      v.dismountedAt = time;
    }
    if (!v.wasMounted && mounted) {
      v.mountedAt = time;
      fx.shockwave(w.x, w.z, 1.2, 0xffd54a);
    }
    v.wasMounted = mounted;
    const pop = Math.max(
      mounted ? 1 - (time - v.mountedAt) / 0.45 : 0,
      !mounted ? 1 - (time - v.dismountedAt) / 0.3 : 0,
    );
    v.shield.position.set(w.x, 0.88, w.z);
    v.shield.rotation.y = v.yaw;
    v.shield.scale.set(0.92, 1.08, 1.1).multiplyScalar(1 + (mounted ? 0 : (1 - pop) * 0.6));
    updateShieldBubble(v.shield, mounted, time, Math.max(0, pop));
    v.badge.visible = mounted;
    if (mounted) v.badge.position.set(w.x - 0.78, 2.08 + Math.sin(time * 4) * 0.03, w.z);
    // V2 Armour: steel shell + one pip per plate; a breaking plate throws steel shards
    if (updateArmourVisual(v.armour, w.x, w.z, v.yaw, p.armour, mounted, time)) {
      fx.wreck(w.x, 0.9, w.z, [
        [0.62, 0.78, 0.9],
        [0.85, 0.9, 0.95],
        [0.35, 0.4, 0.46],
      ]);
      fx.shockwave(w.x, w.z, 1.5, ARMOUR_COLOR);
    }

    // spawn protection (respawn modes): a blinking ring and a blinking body
    const shielded = state.tick < p.protectedUntil && state.match.phase === 'playing';
    v.protect.visible = shielded;
    if (shielded) {
      const blink = protectionBlink(time);
      v.protect.position.set(w.x, 0.05, w.z);
      v.protect.scale.setScalar(1 + 0.12 * Math.sin(time * 14));
      (v.protect.material as MeshBasicMaterial).opacity = blink ? 0.95 : 0.35;
      v.model.root.visible = blink;
    }

    v.ring.position.set(w.x, 0.03, w.z);
    (v.ring.material as MeshBasicMaterial).opacity =
      state.match.phase === 'countdown' ? 0.55 + 0.4 * Math.sin(time * 6) : 0.98;
    v.shadow.position.set(w.x, 0.02, w.z);
    v.name.position.set(w.x, 2.12 + (v.scale - 1) * 1.86, w.z);
    const style = v.you ? playerMarkerMode() : 'original';
    // the identification tag replaces the "You" name tag and the small chevron (decision PI1); `original` draws both
    v.name.visible = style === 'original';
    if (v.marker) {
      v.marker.position.set(w.x, 2.52 + Math.sin(time * 5) * 0.08, w.z);
      v.marker.visible = style === 'original';
    }
    if (v.relation) {
      v.relation.position.set(
        w.x,
        2.6 + (v.scale - 1) * 1.86 + (mounted ? 0.28 : 0) + Math.sin(time * 4 + p.id) * 0.04,
        w.z,
      );
      v.relation.visible = true;
    }
    if (v.you) {
      const crowd = style === 'original' ? 0 : YouMarker.crowding(state.players, p, ctx.alpha);
      const lift = (mounted ? 0.28 : 0) + (v.scale - 1) * 1.86;
      v.you.update(style, w.x, w.z, lift, crowd, ctx.dt, time, shielded);
    }
    const dazed = state.tick < p.dazedUntil;
    v.stars.forEach((s, i) => {
      s.visible = dazed;
      if (dazed) {
        const a = time * 6 + (i * Math.PI * 2) / 3;
        s.position.set(w.x + Math.cos(a) * 0.32, 1.85 + (mounted ? 0.28 : 0), w.z + Math.sin(a) * 0.34);
      }
    });
    const cursed = p.curse !== null && state.tick < p.curse.until;
    v.curse.visible = cursed;
    if (cursed) {
      v.curse.position.set(w.x, 0.6, w.z);
      v.curse.material.opacity = 0.45 + 0.3 * Math.sin(time * 9);
    }
    const entering = p.entryUntil !== null;
    v.voucher.visible = entering;
    if (entering) {
      v.voucher.position.set(w.x, 2.48 + Math.sin(time * 8) * 0.06, w.z);
      v.ring.scale.setScalar(0.96 + 0.14 * Math.sin(time * 10));
    } else v.ring.scale.setScalar(0.96);
  }

  /** Respawn modes: a fallen fighter is back; undo the death pose and the hidden markers. */
  private revive(ctx: FrameContext, v: Visual, w: Vector3): void {
    v.deadAt = null;
    v.ring.visible = true;
    v.shadow.visible = true;
    v.name.visible = true;
    v.model.root.visible = true;
    v.model.rigged?.revive();
    ctx.fx.shockwave(w.x, w.z, 1.4, 0x7fd4ff);
  }

  private poseDead(ctx: FrameContext, p: Player, v: Visual, base: Vector3): void {
    const { time, fx } = ctx;
    const m = v.model;
    const sc = (m.rigged ? 1 : SCALE) * v.scale;
    v.ring.visible = false;
    v.name.visible = false;
    if (v.marker) v.marker.visible = false;
    if (v.relation) v.relation.visible = false;
    v.you?.hide();
    v.curse.visible = false;
    v.voucher.visible = false;
    v.badge.visible = false;
    v.shield.visible = false;
    hideArmourVisual(v.armour, true);
    v.protect.visible = false;
    m.bike.visible = false;

    if (v.deadAt === null) {
      v.deadAt = time;
      const cause = p.elimination?.kind ?? 'flame';
      v.deathDir.set(((p.id * 37) % 7) / 7 - 0.43, 0, (((p.id * 53) % 5) / 5 - 0.5) * 1.4);
      if (cause === 'vehicle') {
        const veh = ctx.state.vehicles.find(
          (o) => p.elimination?.kind === 'vehicle' && o.eventId === p.elimination.eventId,
        );
        const cur = veh?.route[Math.max(0, veh.index)];
        const prev = veh ? veh.route[Math.max(0, veh.index - 1)] : null;
        if (cur && prev && (cur.x !== prev.x || cur.y !== prev.y))
          v.deathDir.set(cur.x - prev.x, 0, cur.y - prev.y).multiplyScalar(2.6);
      }
      fx.comicPuff(p.x, p.y);
      fx.shoes(p.x, p.y, 0xffffff);
    }
    const t = time - v.deadAt;
    const cause = p.elimination?.kind ?? 'flame';
    if (t > DEATH_TIME) {
      m.root.visible = false;
      v.shadow.visible = false;
      for (const s of v.stars) s.visible = false;
      return;
    }
    v.shadow.visible = true;
    m.root.visible = true;
    const k = t / DEATH_TIME;
    if (cause === 'crush' || cause === 'crowd') {
      // Comically squashed flat.
      m.root.position.set(base.x, 0, base.z);
      m.root.scale.set(
        sc * (1 + Math.min(1, t * 5) * 0.5),
        Math.max(0.12, 1 - t * 6) * sc,
        sc * (1 + Math.min(1, t * 5) * 0.5),
      );
      m.root.rotation.set(0, v.yaw, 0);
    } else {
      const air = 0.62;
      // the mission boss (decision BH5) is flung higher and stays down, circled by stars, before he shrinks away
      const boss = ctx.state.mission?.bossId === p.id ? bossDefeatPose(t, DEATH_TIME) : null;
      const h = boss ? boss.lift : t < air ? 3.4 * t * (1 - t / air) * 2 : 0;
      const slide = Math.min(t, 1.1);
      m.root.position.set(base.x + v.deathDir.x * slide * 1.4, h, base.z + v.deathDir.z * slide * 1.4);
      if (m.rigged)
        m.root.rotation.set(0, v.yaw, 0); // the clip does the tumbling
      else
        m.root.rotation.set(
          cause === 'vehicle' ? t * 9 : Math.min(t * 6, Math.PI / 2),
          v.yaw + t * (cause === 'vehicle' ? 0 : 8) * (t < air ? 1 : 0),
          cause === 'vehicle' ? t * 5 : 0,
        );
      m.root.scale.setScalar(sc * (boss ? boss.scale : k > 0.75 ? Math.max(0, 1 - (k - 0.75) * 4) : 1));
    }
    v.shadow.position.set(
      base.x + v.deathDir.x * Math.min(t, 1.1) * 1.4,
      0.02,
      base.z + v.deathDir.z * Math.min(t, 1.1) * 1.4,
    );
    v.stars.forEach((s, i) => {
      s.visible = t > 0.5 && t < DEATH_TIME;
      const a = time * 5 + (i * Math.PI * 2) / 3;
      s.position.set(
        m.root.position.x + Math.cos(a) * 0.3,
        0.5 + Math.sin(time * 3) * 0.05,
        m.root.position.z + Math.sin(a) * 0.3,
      );
    });
    if (m.rigged) {
      m.rigged.playFinal(cause === 'vehicle' ? 'DieVehicle' : 'DieBlast', 1.4);
      m.rigged.update(ctx.dt);
    } else {
      m.legL.rotation.x = Math.sin(time * 30) * 0.6;
      m.legR.rotation.x = -Math.sin(time * 30) * 0.6;
    }
  }

  dispose(): void {
    this.visuals.clear();
    this.teams.clear();
  }
}
