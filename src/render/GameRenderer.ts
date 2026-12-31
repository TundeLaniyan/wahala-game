import {
  Color,
  Fog,
  Frustum,
  Matrix4,
  PCFShadowMap,
  Scene,
  Sphere,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { PICKUP_DEFS } from '../sim';
import type { GameState, SimEvent } from '../sim';
import { createBackdrop } from './assets/backdrop';
import { releaseSkeletons } from './assets/library';
import { createSceneLights } from './lighting';
import { arenaLook } from './arenaLook';
import { installGrading } from './grading';
import { applyGrit, setGritWorld } from './grit';
import type { GritClass } from './grit';
import type { SceneLights } from './lighting';
import type { Backdrop } from './assets/backdrop';
import { CameraRig } from './cameraRig';
import { cameraModeForMatch, selectShot } from './cameraModes';
import { clipEnvironment, renderClip } from './sectorClip';
import { FieldEquipmentViews, hasFieldEquipment } from './views/FieldEquipmentViews';
import type { CameraMode } from './cameraModes';
import { createLayout } from './coords';
import type { Layout } from './coords';
import { Effects } from './fx/Effects';
import { wreckColors } from './wreckColors';
import type { ShakeMode } from './shake';
import { profileFor, rungOfPreset, rungOfSetting } from './quality';
import type { QualityLevel, QualityProfile, QualitySetting } from './quality';
import {
  AdaptiveQuality,
  deviceFingerprint,
  detectCapabilities,
  estimateRung,
  loadLearned,
  saveLearned,
} from './perf';
import type { AdaptiveStatus, CapabilityEnv, DeviceHints, QualityChange } from './perf';
import type { EntryPick, FrameInfo } from './types';
import { BUMP_AMOUNT, bumpVector } from './views/bumpModel';
import { debrisKindFor } from './assets/props';
import { NEW_ARENA_ART } from './arenas/newArenas';
import { LivingEnvironment } from './env/LivingEnvironment';
import type { LivingStats } from './env/LivingEnvironment';
import { resolveEnv } from './env/plan';
import { ArenaView, softTilt } from './views/ArenaView';
import { FlameViews } from './views/FlameViews';
import { GeneratorViews } from './views/GeneratorViews';
import { OverlayViews } from './views/OverlayViews';
import { PickupViews } from './views/PickupViews';
import { SupplyMarkViews } from './views/SupplyMarkViews';
import { PlayerViews } from './views/PlayerViews';
import { JunctionViews } from './views/JunctionViews';
import { KnockdownViews } from './views/KnockdownViews';
import { CombatPilotViews, hasCombatPilot } from './views/CombatPilotViews';
import { EnemyTelegraphViews, hasEnemyTelegraphs } from './views/EnemyTelegraphViews';
import type { TelegraphStats } from './views/EnemyTelegraphViews';
import { VehicleViews } from './views/VehicleViews';
import { TrapViews } from './views/TrapViews';
import { StageHazardViews } from './views/StageHazardViews';
import { MissionViews } from './views/MissionViews';
import type { MissionMarkerStats } from './views/MissionViews';
import { RaidViews, isRaidMatch } from './views/RaidViews';
import { NightLightViews, nightLightingOf } from './views/NightLightViews';
import type { NightStatus } from './views/NightLightViews';
import { ObjectiveMarkers, hasObjectivePins } from './views/ObjectiveMarkers';
import type { ObjectiveMarkerStats } from './views/ObjectiveMarkers';
import type { RaidViewStats } from './views/RaidViews';
import { DamageViews, hasCampaignFeedback } from './views/DamageViews';
import { ProjectileViews } from './views/ProjectileViews';
import type { FrameContext, View } from './views/types';
import { disposeTextures } from './textures';

export interface RenderStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  particles: number;
  pixelRatio: number;
  quality: QualityLevel;
  /** Name of the ladder rung in use ("Medium-Low"), and whether Auto chose it. */
  qualityName: string;
  auto: boolean;
  /** GPU resources alive now (`renderer.info.memory`): a leak check across match loads. */
  geometries?: number;
  textures?: number;
  /** How long the last match took to build its scene, ms. */
  loadMs?: number;
}

/** What Settings and the debug handle show about graphics quality. */
export interface QualityStatus {
  setting: QualitySetting;
  auto: boolean;
  rung: number;
  name: string;
  level: QualityLevel;
  pixelRatio: number;
  /** Median fps of the adaptive window (0 when Auto has not measured yet or is off). */
  fps: number;
  /** The first guess and why (hints are only a starting point). */
  estimate: { rung: number; ceiling: number; reasons: string[] };
  /** Auto started from a remembered measurement of this device. */
  learned: boolean;
  controller: AdaptiveStatus;
}

/** A quality change Auto made, for the notice and the debug log. */
export interface QualityEvent {
  change: QualityChange;
  profile: QualityProfile;
}

export type CameraView = 'action' | 'overview';

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  quality: QualitySetting;
  /** Called when Auto moves the quality (the app shows a rate-limited notice). */
  onQualityChange?: (e: QualityEvent) => void;
  /** Browser objects for the capability estimate (defaults to the page's own; tests pass fakes). */
  capabilityEnv?: CapabilityEnv;
  /** Where the learned rung is kept (defaults to localStorage when available). */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  /** Forces a camera mode for every match (debug `?cam=stadium`); default: chosen per arena. */
  cameraMode?: CameraMode | null;
  onContextLost?: () => void;
  /** The outfit look the local player has equipped and owns (assets/fighterLooks.ts), read while drawing. */
  localLook?: () => string | null;
}

/** The page's own browser objects for the capability estimate; every piece is optional. */
function pageEnv(): CapabilityEnv {
  const w = globalThis as unknown as Partial<{
    navigator: CapabilityEnv['navigator'];
    screen: CapabilityEnv['screen'];
    devicePixelRatio: number;
    matchMedia: CapabilityEnv['matchMedia'];
    document: { createElement(tag: string): unknown };
  }>;
  return {
    navigator: w.navigator,
    screen: w.screen,
    devicePixelRatio: w.devicePixelRatio,
    matchMedia: w.matchMedia?.bind(globalThis),
    createCanvas: w.document
      ? () => w.document!.createElement('canvas') as { getContext(t: string): unknown }
      : undefined,
  };
}

function safeStorage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Owns the WebGL renderer and the scene for one match. It only READS the simulation state and
 * consumes SimEvents; it never changes game state.
 */
export class GameRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private rig!: CameraRig;
  private layout!: Layout;
  private effects!: Effects;
  private backdrop!: Backdrop;
  private arena!: ArenaView;
  private overlays!: OverlayViews;
  private vehicles!: VehicleViews;
  private stage: StageHazardViews | null = null;
  private missionMarkers: MissionViews | null = null;
  /** Classic raid world markers, damage feedback and projectiles (campaign matches only; a normal match builds none). */
  private raid: RaidViews | null = null;
  /** Field missions and raids: the pins over every live target (docs/MISSION_GUIDANCE.md, decision MG4). */
  private pins: ObjectiveMarkers | null = null;
  private damage: DamageViews | null = null;
  private projectiles: ProjectileViews | null = null;
  /** The human's swing feedback (combat pilot, lab, Classic, raids and missions). */
  private pilot: CombatPilotViews | null = null;
  private telegraphs: EnemyTelegraphViews | null = null;
  /** A night raid's darkness mask, beams and hiding (null in every other match, decision NL4). */
  private night: NightLightViews | null = null;
  private localId = 0;
  private readonly localLook: (() => string | null) | undefined;
  private readonly seatLooks = new Map<number, string>();
  /** The stage's living environment (ambient traffic, crowds); null for arenas without one or with `?noenv`. */
  private living: LivingEnvironment | null = null;
  private views: View[] = [];
  private players: PlayerViews | null = null;
  /** The last "blocked" cue played (app/blockedMove.ts `seq`); reset with every game. */
  private bumpSeq = 0;
  private lights!: SceneLights;
  private profile: QualityProfile;
  private auto: boolean;
  private setting: QualitySetting;
  private readonly hints: DeviceHints;
  private readonly estimate: ReturnType<typeof estimateRung>;
  private readonly fingerprint: string;
  private readonly adaptive: AdaptiveQuality;
  private readonly learned: boolean;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;
  private readonly onQualityChange: ((e: QualityEvent) => void) | undefined;
  private lastFrameMs = 0;
  /** Debug seam (e2e): while set, only synthetic frames feed the controller (see `debugFeedFrames`). */
  private synthetic: { now: number } | null = null;
  private lastBlastAt = -Infinity;
  private appliedShadows: boolean | null = null;
  private width = 1;
  private height = 1;
  private insets = { top: 0.1, bottom: 0.06 };
  private time = 0;
  private frameAvg = 1 / 60;
  private disposed = false;
  private loaded = false;
  private overviewPreferred = false;
  /** How long the last `loadGame` took to build the scene (ms; debug / performance report). */
  private lastLoadMs = 0;
  private frames = 0;
  /** Debug / art review only: a forced close shot of a world point (null = normal camera). */
  private inspect: { x: number; z: number; zoom: number } | null = null;
  private readonly cameraOverride: CameraMode | null;
  private mode: CameraMode = 'arena';
  /** Camera shake mode (render/shake.ts); 'off' on touch devices by default, set by the app. */
  private shakeMode: ShakeMode = 'subtle';
  private readonly frustum = new Frustum();
  private readonly viewProj = new Matrix4();
  private readonly sphere = new Sphere();
  /** Is a floor circle (world x, z, radius) inside the last frame's view? (follow camera LOD) */
  private readonly inView = (x: number, z: number, radius: number): boolean => {
    this.sphere.center.set(x, 0.9, z);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  };

  /** Other seats' looks, when a match server says what they wear (cosmetic; none offline). */
  setSeatLooks(looks: Readonly<Record<number, string>>): void {
    this.seatLooks.clear();
    for (const [seat, look] of Object.entries(looks)) this.seatLooks.set(Number(seat), look);
  }

  constructor(opts: RendererOptions) {
    this.localLook = opts.localLook;
    this.setting = opts.quality;
    this.auto = opts.quality === 'auto';
    this.cameraOverride = opts.cameraMode ?? null;
    this.onQualityChange = opts.onQualityChange;
    this.storage = opts.storage ?? safeStorage();
    // First guess from what the browser says about the device (and, if this device was measured before,
    // from that); the adaptive controller then follows the real frame times.
    this.hints = detectCapabilities(opts.capabilityEnv ?? pageEnv());
    this.estimate = estimateRung(this.hints);
    this.fingerprint = deviceFingerprint(this.hints);
    const remembered = loadLearned(this.storage, this.fingerprint, Date.now());
    this.learned = remembered !== null;
    const autoStart = Math.min(remembered ?? this.estimate.rung, this.estimate.ceiling);
    this.adaptive = new AdaptiveQuality({
      start: autoStart,
      ceiling: this.estimate.ceiling,
      now: performance.now() / 1000,
    });
    this.profile = profileFor(rungOfSetting(opts.quality, autoStart));
    this.renderer = new WebGLRenderer({
      canvas: opts.canvas,
      antialias: this.profile.antialias,
      powerPreference: 'high-performance',
      stencil: true, // occlusion silhouettes (assets/xray.ts)
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    installGrading(this.renderer);
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0xe3b985);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      opts.onContextLost?.();
    });
  }

  /** Builds the scene for a freshly created game. Safe to call again for a rematch. */
  loadGame(state: GameState): void {
    const started = performance.now();
    this.buildGame(state);
    this.lastLoadMs = performance.now() - started;
  }

  private buildGame(state: GameState): void {
    this.unload();
    this.bumpSeq = 0;
    this.layout = createLayout(state.width, state.height);
    this.rig = new CameraRig(this.layout);
    this.mode = cameraModeForMatch(state, this.cameraOverride);
    this.effects = new Effects(this.layout, this.profile);
    this.effects.shaker.mode = this.shakeMode;
    this.appliedShadows = null;
    // shader compiles and first draws are not evidence about steady-state speed
    this.adaptive.suspend(this.now(), 6);

    const look = arenaLook(state.arenaId);
    this.scene.background = new Color(look.sky);
    this.scene.fog = new Fog(look.fog.color, look.fog.near, look.fog.far);
    this.renderer.setClearColor(look.sky);
    this.renderer.toneMappingExposure = look.exposure;
    this.lights = createSceneLights(this.scene, this.renderer, look, this.profile.flameLights > 0);
    setGritWorld(look.grit.tone, look.grit.dirt, look.grit.dust);

    this.backdrop = createBackdrop(this.layout, this.profile, state.arenaId);
    this.arena = new ArenaView(state, this.layout);
    const generators = new GeneratorViews();
    const flames = new FlameViews(this.profile.flameLights);
    const pickups = new PickupViews();
    const supplies = new SupplyMarkViews((i) => this.arena.hideAmount(i), softTilt);
    const traps = new TrapViews(state.width * state.height);
    const players = new PlayerViews();
    this.players = players;
    players.setWardrobe({ local: () => this.localLook?.() ?? null, seats: this.seatLooks });
    players.setCrowdSilhouette(this.profile.crowdSilhouette);
    this.vehicles = new VehicleViews();
    this.overlays = new OverlayViews();
    const knockdown = new KnockdownViews();
    this.stage = new StageHazardViews(state, this.layout, this.effects, this.profile);
    this.views = [
      this.arena,
      supplies,
      traps,
      generators,
      flames,
      pickups,
      players,
      this.vehicles,
      this.overlays,
      knockdown,
      this.stage,
    ];
    // campaign missions only (a normal match builds nothing): objective nodes, strike / rail telegraphs, the boss
    // (`?nomarkers` leaves them out, to measure what they cost)
    const noMarkers =
      typeof location !== 'undefined' && new URLSearchParams(location.search).has('nomarkers');
    this.missionMarkers = state.mission && !noMarkers ? new MissionViews() : null;
    if (this.missionMarkers) this.views.push(this.missionMarkers);
    // classic raids: cargo, belts, doors, extraction; campaign matches: damage feedback and thrown objects (docs/RAID_PRESENTATION.md)
    this.raid = isRaidMatch(state) ? new RaidViews() : null;
    if (this.raid) this.views.push(this.raid);
    // a night raid (raid data `lighting`): the darkness mask and the beams, updated before the views that hide in it
    const lighting = nightLightingOf(state);
    // (only the beams' segment count follows the preset: the mask, the lit tiles and the hiding never do)
    const coarse = this.profile.level === 'low' || this.profile.level === 'veryLow';
    this.night = lighting ? new NightLightViews(state, lighting, coarse ? 10 : 16) : null;
    if (this.night) this.views.unshift(this.night);
    if (hasCampaignFeedback(state)) {
      this.damage = new DamageViews(players);
      this.projectiles = new ProjectileViews();
      this.views.push(this.projectiles, this.damage);
    }
    // the combat pilot's wind-up / counter-window rings and swing feedback (decision CP4): pilot matches only
    this.pilot = hasCombatPilot(state) ? new CombatPilotViews(players) : null;
    if (this.pilot) this.views.push(this.pilot);
    // every match with campaign enemies: their wind-ups, aimed tiles, throw lines and open windows (decision SV1)
    this.telegraphs = hasEnemyTelegraphs(state) ? new EnemyTelegraphViews(players) : null;
    if (this.telegraphs) this.views.push(this.telegraphs);
    // field equipment of a destroyTargets leg (docs/CAMPAIGN_SECTOR_AI.md): only a mission with equipment builds it
    const equipment = hasFieldEquipment(state) ? new FieldEquipmentViews() : null;
    if (equipment) {
      this.views.push(equipment);
      this.scene.add(equipment.group);
      equipment.group.userData.grit = 'vehicle';
    }
    // the objective pins of a field mission or a raid (after the objects they hang over)
    this.pins = hasObjectivePins(state) ? new ObjectiveMarkers() : null;
    if (this.pins) {
      this.views.push(this.pins);
      this.scene.add(this.pins.group);
      this.pins.group.userData.grit = 'none';
    }
    // Hold the Junction only: the capture zone on the floor (docs/TEAM_COMBAT_EXPERIMENT.md)
    const junction = state.junction ? new JunctionViews() : null;
    if (junction) this.views.push(junction);
    this.living = this.createLiving(state);
    if (this.living) this.views.push(this.living);
    this.scene.add(
      this.backdrop.root,
      this.arena.group,
      supplies.group,
      traps.group,
      generators.group,
      flames.group,
      pickups.group,
      players.group,
      this.vehicles.group,
      this.overlays.group,
      knockdown.group,
      this.stage.group,
      this.effects.group,
    );
    if (junction) {
      this.scene.add(junction.group);
      junction.group.userData.grit = 'none';
    }
    if (this.living) this.scene.add(this.living.group);
    if (this.missionMarkers) this.scene.add(this.missionMarkers.group);
    if (this.raid) this.scene.add(this.raid.group);
    if (this.projectiles) this.scene.add(this.projectiles.group);
    if (this.damage) this.scene.add(this.damage.group);
    if (this.pilot) this.scene.add(this.pilot.group);
    if (this.telegraphs) this.scene.add(this.telegraphs.group);
    if (this.night) this.scene.add(this.night.group);

    const tag = (o: { userData: Record<string, unknown> }, cls: GritClass): void => {
      o.userData.grit = cls;
    };
    tag(this.backdrop.root, 'scenery');
    tag(this.arena.group, 'scenery');
    tag(supplies.group, 'none');
    tag(traps.group, 'none');
    tag(generators.group, 'vehicle');
    // a night raid: a generator keeps part of its own light in the dark (its body stays findable, decision NL6)
    generators.group.userData.nightK = 0.45;
    tag(flames.group, 'none');
    tag(pickups.group, 'none');
    tag(players.group, 'player');
    tag(this.vehicles.group, 'vehicle');
    tag(this.overlays.group, 'none');
    tag(knockdown.group, 'none');
    tag(this.stage.group, 'none');
    tag(this.effects.group, 'none');
    if (this.living) tag(this.living.group, 'none');
    if (this.missionMarkers) tag(this.missionMarkers.group, 'none');
    // a night raid's cargo, doors and belts take the darkness mask (no weathering: class `night`); lit raids unchanged
    if (this.raid) tag(this.raid.group, this.night ? 'night' : 'none');
    if (this.projectiles) tag(this.projectiles.group, 'none');
    if (this.damage) tag(this.damage.group, 'none');
    if (this.telegraphs) tag(this.telegraphs.group, 'none');
    if (this.night) tag(this.night.group, 'none');
    this.weather();

    this.loaded = true;
    this.applyQuality();
    this.resize(this.width, this.height);
  }

  /** The arena's living environment, if its art declares one (data in `ArenaArt.env`); `?noenv` turns it off for measuring. */
  private createLiving(state: GameState): LivingEnvironment | null {
    const src = NEW_ARENA_ART()[state.arenaId]?.env;
    if (!src || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('noenv')))
      return null;
    const board = { cols: state.width, rows: state.height };
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // a mission sector: traffic and crowds nowhere near the part of the district in play are left out
    return new LivingEnvironment(clipEnvironment(resolveEnv(src, board), renderClip(state)), {
      board,
      profile: this.profile,
      reducedMotion: reduced,
    });
  }

  /** A move request the raid refused: a short bump of the local fighter, once per cue (not with reduced motion). */
  private playBump(info: FrameInfo): void {
    const cue = info.blocked;
    if (!cue || cue.seq === this.bumpSeq) return;
    this.bumpSeq = cue.seq;
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || info.paused || info.skipping) return;
    const v = bumpVector(cue.dir);
    this.players?.jolt(info.localPlayerId, v.dx, v.dz, BUMP_AMOUNT);
  }

  /** What the living environment built (debug / performance report); null when the arena has none. */
  livingStats(): LivingStats | null {
    return this.living?.stats() ?? null;
  }

  /** Applies the grit (weathering) patch to every material in the scene that does not have it yet. */
  private weather(): void {
    for (const child of this.scene.children) applyGrit(child, 'none');
  }

  private unload(): void {
    if (!this.loaded) return;
    for (const v of this.views) v.dispose();
    this.effects.dispose();
    this.lights.dispose();
    this.backdrop.dispose();
    // every rigged character of the match (fighters, enemies, street life, crowds) owns its skeleton's bone texture:
    // without this each match start left about 42 of them on the GPU (docs/CAMPAIGN_CAMERA.md, "Asset lifecycle")
    releaseSkeletons(this.scene);
    this.scene.clear();
    this.views = [];
    this.players = null;
    this.stage = null;
    this.missionMarkers = null;
    this.raid = null;
    this.pins = null;
    this.damage = null;
    this.projectiles = null;
    this.pilot = null;
    this.telegraphs = null;
    this.night = null;
    this.living = null;
    this.loaded = false;
  }

  setInsets(top: number, bottom: number): void {
    this.insets = { top, bottom };
    if (this.loaded) this.rig.fit(this.width / this.height, this.insets, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    const dpr = Math.min(this.profile.maxPixelRatio, globalThis.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    if (this.loaded) {
      this.rig.fit(this.width / this.height, this.insets, this.height);
      this.effects.setPixelScale(this.rig.pixelScale(this.height * dpr));
      this.backdrop.setPixelScale(this.rig.pixelScale(this.height * dpr));
      this.stage?.setPixelScale(this.rig.pixelScale(this.height * dpr));
      this.living?.setPixelScale(this.rig.pixelScale(this.height * dpr));
    }
  }

  /**
   * Stadium mode only: 'action' = the close follow camera, 'overview' = the whole arena. Standard
   * matches (`arena` mode) always show the whole arena and ignore this.
   */
  setCameraView(view: CameraView): void {
    this.overviewPreferred = view === 'overview';
  }

  /** Camera shake: 'off' (touch default, reduced motion) or 'subtle' (short, small, bounded). */
  setShake(mode: ShakeMode): void {
    this.shakeMode = mode;
    if (this.loaded) {
      this.effects.shaker.mode = mode;
      if (mode === 'off') this.effects.shaker.reset();
    }
  }

  /** Debug / tests: the shake mode and the current trauma (0..cap). */
  shakeStatus(): { mode: ShakeMode; trauma: number } {
    return { mode: this.shakeMode, trauma: this.loaded ? this.effects.shaker.trauma : 0 };
  }

  /** Camera mode of the loaded match: 'arena' (whole arena, fixed), 'stadium' (City Rumble follow) or 'campaign'. */
  cameraMode(): CameraMode {
    return this.mode;
  }

  /**
   * The graphics setting from Settings: a manual preset pins that rung (Auto never touches it); 'auto' hands
   * the choice to the adaptive controller, starting from the rung the player was just looking at.
   */
  setQuality(setting: QualitySetting): void {
    this.setting = setting;
    this.auto = setting === 'auto';
    if (setting === 'auto') this.adaptive.reset(this.profile.rung, this.now());
    else this.profile = profileFor(rungOfPreset(setting));
    this.synthetic = null;
    this.applyQuality();
    this.resize(this.width, this.height);
  }

  /** Wall clock in seconds (the controller's clock outside tests). */
  private now(): number {
    return this.synthetic ? this.synthetic.now : performance.now() / 1000;
  }

  /**
   * Makes the running match follow `this.profile`. Cheap live knobs only (pixel ratio, shadow map, particle
   * density, crowd / street-life share, ambient, animation stride); the materials are recompiled only when
   * the shadow pass is switched on or off, because that changes their shaders.
   */
  private applyQuality(): void {
    const p = this.profile;
    this.renderer.shadowMap.enabled = p.shadows;
    if (!this.loaded) return;
    this.lights.setShadows(p.shadows, p.shadowMapSize);
    if (this.appliedShadows !== p.shadows) {
      this.appliedShadows = p.shadows;
      this.scene.traverse((o) => {
        const m = (o as { material?: { needsUpdate: boolean } | { needsUpdate: boolean }[] }).material;
        if (Array.isArray(m)) for (const x of m) x.needsUpdate = true;
        else if (m) m.needsUpdate = true;
      });
    }
    this.arena.setViewClearStride(p.viewClearStride);
    this.arena.setFootprintBudget(p.occlusionFootprints);
    this.players?.setCrowdSilhouette(p.crowdSilhouette);
    this.effects.setQuality(p);
    this.backdrop.setQuality(p);
    this.living?.setProfile(p);
  }

  /** What Settings and the debug handle show. */
  qualityStatus(): QualityStatus {
    const controller = this.adaptive.status(this.now());
    return {
      setting: this.setting,
      auto: this.auto,
      rung: this.profile.rung,
      name: this.profile.name,
      level: this.profile.level,
      pixelRatio: Math.min(this.profile.maxPixelRatio, globalThis.devicePixelRatio || 1),
      fps: this.auto ? controller.fps : 0,
      estimate: { rung: this.estimate.rung, ceiling: this.estimate.ceiling, reasons: this.estimate.reasons },
      learned: this.learned,
      controller,
    };
  }

  /**
   * Debug / e2e: feeds `count` synthetic frames of `frameMs` to the Auto controller on a virtual clock and
   * applies what it decides, exactly as real frames would. While any are fed, real frames are not sampled.
   * `setQuality()` ends the synthetic mode.
   */
  debugFeedFrames(frameMs: number, count: number, opts: { busy?: boolean } = {}): QualityChange[] {
    const changes: QualityChange[] = [];
    if (!this.auto) return changes;
    if (!this.synthetic) {
      // enter the synthetic clock: measuring starts afresh at the rung in use, with no warm-up pause
      this.synthetic = { now: performance.now() / 1000 };
      this.adaptive.reset(this.profile.rung, this.synthetic.now, 0);
    }
    for (let i = 0; i < count; i++) {
      this.synthetic.now += frameMs / 1000;
      const c = this.adaptive.frame(frameMs / 1000, this.synthetic.now, opts);
      if (c) {
        changes.push(c);
        this.adoptChange(c);
      }
    }
    return changes;
  }

  /** Auto moved the quality: apply it, remember it for this device, tell the app. */
  private adoptChange(change: QualityChange): void {
    this.profile = profileFor(change.to);
    this.applyQuality();
    this.resize(this.width, this.height);
    saveLearned(this.storage, this.fingerprint, change.to, Date.now());
    this.onQualityChange?.({ change, profile: this.profile });
  }

  /** Reacts to simulation events with particles, camera shake and floating text. Call before render(). */
  handleEvents(events: readonly SimEvent[], state: GameState): void {
    if (!this.loaded) return;
    const fx = this.effects;
    this.players?.onEvents(events);
    this.stage?.handleEvents(events, state);
    this.living?.handleEvents(events);
    this.raid?.handleEvents(events, fx, this.layout);
    this.projectiles?.handleEvents(events, state, fx, this.layout);
    this.damage?.handleEvents(events, state, fx, this.layout, this.localId);
    this.pilot?.handleEvents(events, state, fx, this.layout, this.localId);
    this.telegraphs?.handleEvents(events, state, fx);
    this.missionMarkers?.handleEvents(events, state, fx, this.layout);
    for (const e of events) {
      switch (e.type) {
        case 'generatorExploded':
          this.lastBlastAt = this.time;
          fx.explosion(e.x, e.y, e.range);
          break;
        case 'generatorPlaced':
          fx.dust(e.x, e.y, 3, 0.4);
          break;
        case 'blockDestroyed': {
          const variant = this.arena.variantAt(e.x, e.y);
          fx.blockDebris(e.x, e.y, e.by === 'crush' ? 'concrete' : debrisKindFor(variant));
          break;
        }
        case 'pickupRevealed':
          fx.sparkle(e.x, e.y, PICKUP_DEFS[e.kind].color);
          break;
        case 'pickupDropped':
          fx.sparkle(e.x, e.y, PICKUP_DEFS[e.kind].color);
          break;
        case 'pickupCollected': {
          const p = state.players[e.playerId]!;
          const def = PICKUP_DEFS[e.kind];
          fx.sparkle(p.x, p.y, def.color);
          if (!e.wasted) fx.floatText(p.x, p.y, def.short.toUpperCase(), def.bad ? '#d58cff' : '#ffffff');
          else fx.floatText(p.x, p.y, 'ALREADY!', '#cfcfcf');
          break;
        }
        case 'pickupBurned':
          fx.dust(e.x, e.y, 3, 0.4);
          break;
        case 'playerEliminated':
          fx.shake = Math.min(1, fx.shake + 0.12);
          break;
        case 'okadaMounted': {
          const p = state.players[e.playerId]!;
          fx.floatText(p.x, p.y, 'OKADA!', '#ffe14a');
          fx.sparkle(p.x, p.y, 0xffe14a);
          break;
        }
        case 'okadaBroken':
          // the words ("OKADA SAVED YOU") are a HUD rail notice, never text over the board (decision HC2)
          fx.sparkle(e.x, e.y, 0xffe14a);
          break;
        case 'vehicleLaunched': {
          const v = state.vehicles.find((o) => o.id === e.vehicleId);
          if (v) fx.dust(v.route[0]!.x, v.route[0]!.y, 8, 0.8);
          break;
        }
        case 'vehicleGeneratorReleased': {
          // the carrier lets go: a puff where it was, a pink ring where the generator will land
          fx.dust(e.fromX, e.fromY, 6, 0.7);
          fx.shockwave(this.layout.wx(e.toX), this.layout.wz(e.toY), 1.4, 0xff2f86);
          break;
        }
        case 'knockdownHit': {
          // the object finds the head: a ring, a cloud of dust and a small jolt of the screen
          fx.shockwave(this.layout.wx(e.x), this.layout.wz(e.y), 1.8, 0xffe14a);
          fx.dust(e.x, e.y, 10, 0.8);
          fx.shake = Math.min(1, fx.shake + 0.22);
          break;
        }
        case 'streakRewardEarned': {
          const p = state.players[e.playerId]!;
          fx.shockwave(this.layout.wx(p.x), this.layout.wz(p.y), 2.2, 0x6cf0a0);
          break;
        }
        case 'vehicleHitPlayer':
        case 'vehicleHitGenerator':
          fx.shake = Math.min(1, fx.shake + 0.18);
          break;
        case 'vehicleDamaged': {
          const v = state.vehicles.find((o) => o.id === e.vehicleId);
          const t = v?.route[Math.max(0, v.index)];
          if (t) fx.floatText(t.x, t.y, `-${e.damage}`, '#ff9a5a');
          break;
        }
        case 'vehicleDestroyed': {
          const info = this.vehicles.wreckInfo(e.vehicleId);
          if (info) fx.wreck(info.x, 0.5, info.z, wreckColors(info.kind));
          else fx.wreck(this.layout.wx(e.x), 0.5, this.layout.wz(e.y), wreckColors('danfo'));
          break;
        }
        case 'skillUsed': {
          const p = state.players[e.playerId]!;
          fx.shockwave(this.layout.wx(p.x), this.layout.wz(p.y), 1.1, 0xffffff);
          break;
        }
        case 'playerPushed':
          fx.dust(e.fromX, e.fromY, 5, 0.5);
          break;
        case 'contactUsed': {
          // kick / punch: a burst where the foot or fist met the generator
          const p = state.players[e.playerId]!;
          if (e.ability === 'kick') fx.dust(p.x, p.y, 4, 0.5);
          else if (e.ability === 'punch')
            fx.shockwave(this.layout.wx(p.x), this.layout.wz(p.y), 0.8, 0xffd23f);
          break;
        }
        case 'playerDazed': {
          const p = state.players[e.playerId]!;
          fx.floatText(p.x, p.y, 'DAZED!', '#ffe14a');
          break;
        }
        case 'cursed': {
          const p = state.players[e.playerId]!;
          const label = { slow: 'SLOW!', inverted: 'WRONG WAY!', weakFire: 'WEAK FIRE!' }[e.curse];
          fx.floatText(p.x, p.y, label, '#d58cff');
          break;
        }
        case 'generatorCarried': {
          const p = state.players[e.playerId]!;
          if (e.bonus) fx.floatText(p.x, p.y, '+1s', '#c08cff');
          break;
        }
        case 'generatorDisarmed': {
          const g = state.generators.find((o) => o.id === e.generatorId);
          if (g) fx.floatText(g.x, g.y, 'DISARMED', '#cfd6dd');
          break;
        }
        case 'generatorDudCleaned':
          fx.dust(e.x, e.y, 5, 0.5);
          break;
        case 'hazardTriggered': {
          const p = state.players[e.playerId]!;
          fx.floatText(p.x, p.y, e.kind === 'pothole' ? 'WHOOPS!' : 'SLIPPERY!', '#ffffff');
          fx.trapContact(p.x, p.y, e.kind);
          break;
        }
        case 'crowdLanded':
          if (e.kind === 'firecracker') fx.explosion(e.x, e.y, 1);
          else fx.shockwave(this.layout.wx(e.x), this.layout.wz(e.y), 1.2, 0x80e0ff);
          break;
        case 'crushLanded':
          // no shake: the Crush / City Rumble closing lands many tiles a second (decision WA6)
          break;
        case 'trapsActivated':
          // the floor gives way: a small jolt (bounded by the shake budget) and a puff of grit per new trap
          fx.shake = Math.min(1, fx.shake + 0.15);
          for (const t of e.tiles) fx.dust(t.index % state.width, Math.floor(t.index / state.width), 4, 0.5);
          break;
        default:
          break;
      }
    }
  }

  /** Draws one frame. `alpha` is the fraction of the next simulation tick that has elapsed. */
  render(state: GameState, alpha: number, dt: number, info: FrameInfo): void {
    if (!this.loaded || this.disposed) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const ctx: FrameContext = {
      state,
      alpha,
      time: this.time,
      dt,
      info,
      layout: this.layout,
      fx: this.effects,
      // follow camera: views may skip what the last frame did not show (the fixed camera shows it all)
      inView: this.mode !== 'arena' && !info.attract ? this.inView : undefined,
      camera: this.rig.camera,
      night: this.night ?? undefined,
    };
    this.localId = info.localPlayerId;
    this.playBump(info);
    if (ctx.inView) {
      const cam = this.rig.camera;
      this.frustum.setFromProjectionMatrix(
        this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      );
    }
    for (const v of this.views) v.update(ctx);
    // models created mid-match (vehicles, wrecks, a player's swapped model) get weathered too
    if (++this.frames % 30 === 0) this.weather();
    this.effects.update(dt, this.time);
    this.backdrop.update(this.time, info.excitement, dt);
    const shot = this.inspect
      ? {
          kind: 'action' as const,
          focus: this.inspect,
          lead: { x: 0, z: 0 },
          keep: [],
          zoom: this.inspect.zoom,
          free: true,
        }
      : selectShot(this.mode, state, this.layout, info.localPlayerId, alpha, {
          preferOverview: this.overviewPreferred,
          choosingEntry: info.entryOverlay !== null,
          attract: info.attract === true,
          focusId: info.focusPlayerId ?? null,
        });
    const shake = info.attract === true ? 0 : this.effects.shaker.offset(this.time);
    this.rig.update(dt, this.time, shake, shot, info.attract === true);
    this.renderer.render(this.scene, this.rig.camera);
    this.trackPerformance(dt, info);
  }

  /**
   * Frame-time bookkeeping. `dt` (clamped) feeds the displayed fps; the wall-clock gap between two renders
   * is what the player actually experiences and is what Auto measures. Paused and fast-forward frames are not
   * sampled, and an explosion burst defers a drop (adaptive.ts).
   */
  private trackPerformance(dt: number, info: FrameInfo): void {
    this.frameAvg = this.frameAvg * 0.95 + dt * 0.05;
    const nowMs = performance.now();
    const gap = this.lastFrameMs > 0 ? (nowMs - this.lastFrameMs) / 1000 : 0;
    this.lastFrameMs = nowMs;
    if (!this.auto || this.synthetic || gap <= 0) return;
    if (info.paused || info.skipping || info.attract) {
      this.adaptive.suspend(nowMs / 1000, 2);
      return;
    }
    const busy = this.time - this.lastBlastAt < 1.5;
    const change = this.adaptive.frame(gap, nowMs / 1000, { busy });
    if (change) this.adoptChange(change);
  }

  /** Maps a pointer position to the nearest vehicle-entry or turn marker. */
  pickEntry(clientX: number, clientY: number): EntryPick | null {
    if (!this.loaded) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const g = this.rig.screenToGrid(clientX - rect.left, clientY - rect.top, rect.width, rect.height);
    return g ? this.overlays.pick(g.x, g.y) : null;
  }

  /** The clip a seat is playing and the slip drawn now (debug / tests; null before a match is loaded). */
  debugRig(id: number): { clip: string | null; slip: string | null; skin: string | null } | null {
    return this.players?.debugRig(id) ?? null;
  }

  /** The local fighter's crowd silhouette twins: built, and drawn now (debug / tests; null before a match is loaded). */
  debugCrowdSilhouette(): { built: number; shown: number } | null {
    return this.players?.debugCrowdSilhouette() ?? null;
  }

  /** Debug / art review: frame a world point closely (null restores the normal camera). Never used in play. */
  debugInspect(target: { x: number; z: number; zoom?: number } | null): void {
    this.inspect = target ? { x: target.x, z: target.z, zoom: target.zoom ?? 1 } : null;
    this.rig?.cut();
  }

  /** Jumps the camera straight to its current goal (debug/screenshots; the next frame applies it). */
  cutCamera(): void {
    if (this.loaded) this.rig.cut();
  }

  /** Debug / e2e: what the view-clear fade (scenery that hides the followed fighter) is doing now. */
  viewClearStatus(): ReturnType<ArenaView['viewClearStatus']> | null {
    return this.loaded ? this.arena.viewClearStatus() : null;
  }

  /** Debug: camera pose, mode and whether every playable tile is inside the HUD-free band. */
  debugCamera(): {
    position: number[];
    aspect: number;
    fov: number;
    pitchDeg: number;
    distance: number;
    mode: CameraMode;
    arenaInView: boolean;
  } {
    const c = this.rig.camera;
    const pose = this.rig.currentPose();
    return {
      position: c.position.toArray(),
      aspect: c.aspect,
      fov: c.fov,
      pitchDeg: (pose.pitch * 180) / Math.PI,
      distance: pose.distance,
      mode: this.mode,
      arenaInView: this.loaded && this.rig.framesWholeArena(),
    };
  }

  /**
   * Where the playable board is on screen, in CSS pixels of the canvas: its four corners (far-left,
   * far-right, near-right, near-left; the far ones at head height). Null before a match is loaded. The HUD
   * uses it to keep notifications and subtitles off the board; tests assert it.
   */
  boardScreenCorners(): { x: number; y: number }[] | null {
    if (!this.loaded) return null;
    return this.rig.boardCornersNdc().map((p) => ({
      x: ((p.x + 1) / 2) * this.width,
      y: ((1 - p.y) / 2) * this.height,
    }));
  }

  /**
   * Where tile centres are on screen, in CSS pixels of the canvas (`ahead` false = behind the camera). Null before a
   * match is loaded. The HUD's mission compass uses it; it reads the camera and changes nothing.
   */
  projectTiles(
    tiles: readonly { x: number; y: number }[],
  ): { x: number; y: number; ahead: boolean }[] | null {
    if (!this.loaded) return null;
    return this.rig.projectTilesNdc(tiles).map((p) => ({
      x: ((p.x + 1) / 2) * this.width,
      y: ((1 - p.y) / 2) * this.height,
      ahead: p.ahead,
    }));
  }

  /** What the mission markers drew last frame (null outside a mission); debug / performance reports. */
  missionMarkerStats(): MissionMarkerStats | null {
    return this.missionMarkers?.stats() ?? null;
  }

  /** Debug / performance report: stop drawing the mission markers (they keep updating) to compare frames. */
  debugHideMissionMarkers(hidden: boolean): void {
    this.missionMarkers?.setHidden(hidden);
  }

  /**
   * Debug / e2e: the mission sector as drawn - its render clip, its barricades, and the floor tiles (fractional grid
   * coordinates) where the camera looks now: the top and bottom edge of the HUD-free band at the screen's centre line
   * and its left / right edge at mid-height (the lines the sector clamp holds). Null without a sector.
   */
  sectorStatus(): {
    clip: { x0: number; y0: number; x1: number; y1: number };
    barricades: number;
    view: { top: number; bottom: number; left: number; right: number } | null;
  } | null {
    if (!this.loaded) return null;
    const s = this.arena.sectorStatus();
    if (!s) return null;
    const { top, bottom } = this.insets;
    const at = (fx: number, fy: number): { x: number; y: number } | null =>
      this.rig.screenToGrid(fx * this.width, fy * this.height, this.width, this.height);
    const mid = (top + 1 - bottom) / 2;
    const t = at(0.5, top);
    const b = at(0.5, 1 - bottom);
    const l = at(0.015, mid);
    const r = at(0.985, mid);
    const view = t && b && l && r ? { top: t.y, bottom: b.y, left: l.x, right: r.x } : null;
    return { ...s, view };
  }

  /** The objective pins standing now (null without a field mission or a raid); debug / e2e. */
  objectiveMarkerStats(): ObjectiveMarkerStats | null {
    return this.pins?.stats() ?? null;
  }

  /**
   * Debug / e2e (docs/CAMPAIGN_CAMERA.md): the camera mode, what it framed last frame, the floor it shows (the HUD-free
   * band's four corners as fractional grid tiles, min / max) and the board size. Null before a match is loaded.
   */
  cameraStatus(): {
    mode: CameraMode;
    framing: 'fixed' | 'follow' | 'overview';
    view: { x0: number; y0: number; x1: number; y1: number } | null;
    board: { w: number; h: number };
    pose: { x: number; z: number; distance: number };
  } | null {
    if (!this.loaded) return null;
    const { top, bottom } = this.insets;
    const pts = [
      [0, top],
      [1, top],
      [0, 1 - bottom],
      [1, 1 - bottom],
    ].map(([fx, fy]) => this.rig.screenToGrid(fx! * this.width, fy! * this.height, this.width, this.height));
    const ok = pts.every((p) => p !== null);
    const xs = pts.map((p) => p?.x ?? 0);
    const ys = pts.map((p) => p?.y ?? 0);
    const pose = this.rig.currentPose();
    return {
      mode: this.mode,
      framing: this.rig.framing,
      view: ok
        ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
        : null,
      board: { w: this.layout.width, h: this.layout.height },
      pose: { x: pose.x, z: pose.z, distance: pose.distance },
    };
  }

  /** What the raid markers drew last frame (null outside a raid); debug / performance reports. */
  raidStats(): RaidViewStats | null {
    return this.raid?.stats() ?? null;
  }

  /** What a night raid's light drew last frame (null in every other match); debug / e2e (docs/CLASSIC_LIGHTING.md). */
  nightStatus(): NightStatus | null {
    return this.night?.stats() ?? null;
  }

  /** What the enemy telegraphs drew last frame (null in a match without campaign enemies); debug / tests. */
  telegraphStats(): TelegraphStats | null {
    return this.telegraphs?.stats() ?? null;
  }

  /** The campaign health marks drawn last frame: enemies with pips, armour shields, shields saying "needs a blast". */
  damageStats(): { pipEnemies: number; shields: number; needsBlast: number } | null {
    return this.damage ? { pipEnemies: this.damage.pipEnemies, ...this.damage.armourShown } : null;
  }

  /** Debug / performance report: stop drawing the raid markers (they keep updating) to compare frames. */
  debugHideRaid(hidden: boolean): void {
    this.raid?.setHidden(hidden);
  }

  stats(): RenderStats {
    const info = this.renderer.info.render;
    const memory = this.renderer.info.memory;
    return {
      geometries: memory.geometries,
      textures: memory.textures,
      loadMs: Math.round(this.lastLoadMs * 10) / 10,
      fps: Math.round(1 / this.frameAvg),
      drawCalls: info.calls,
      triangles: info.triangles,
      particles: this.loaded ? this.effects.activeParticles : 0,
      pixelRatio: this.renderer.getPixelRatio(),
      quality: this.profile.level,
      qualityName: this.profile.name,
      auto: this.auto,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.unload();
    disposeTextures();
    this.renderer.dispose();
  }
}
