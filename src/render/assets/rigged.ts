import { AnimationMixer, Euler, Group, LoopOnce, LoopRepeat, MathUtils, Quaternion } from 'three';
import type { AnimationAction, AnimationClip, Object3D } from 'three';
import type { CharacterId } from '../../sim';
import { assets } from './library';
import { applyLook, applyOutfit } from './outfit';
import type { FighterIdentity } from '../../assets/fighterIdentity';
import { addRim } from './rim';

export type ClipName =
  | 'Idle'
  | 'Run'
  | 'RunCarry'
  | 'IdleCarry'
  | 'Ride'
  | 'Place'
  | 'Kick'
  | 'Throw'
  | 'Push'
  | 'Walk'
  | 'Windup'
  | 'Strike'
  | 'Alert'
  | 'Stumble'
  | 'Dazed'
  | 'Cheer'
  | 'Win'
  | 'Lose'
  | 'DieBlast'
  | 'DieVehicle';

/** The bones a procedural pose may bend on top of the playing clip (the cast and the enemy models share these names). */
export type LimbBone =
  | 'spine'
  | 'chest'
  | 'head'
  | 'thigh_L'
  | 'thigh_R'
  | 'shin_L'
  | 'shin_R'
  | 'foot_L'
  | 'foot_R'
  | 'upperarm_L'
  | 'upperarm_R'
  | 'forearm_L'
  | 'forearm_R';
/** Radians about each bone's own X, Y and Z axes, added to the clip's pose for the frame (a trap slip / stumble). */
export type LimbPose = Partial<Record<LimbBone, readonly [number, number, number]>>;

/** Character height in the model file (metres) and the height it is drawn at, in tiles. */
const MODEL_HEIGHT = 1.8;
const DRAWN_HEIGHT = 1.86;
export const RIGGED_SCALE = DRAWN_HEIGHT / MODEL_HEIGHT;

/**
 * Adult proportions: the cast was modelled with oversized "toy" heads (1.2x); in play they are
 * drawn at a grounded adult head-to-body ratio. Applied to the head bone after the animation pose,
 * so clips and the menu portraits are unaffected.
 */
export const ADULT_HEAD_SCALE = 0.82;

/** Plays the named clips of a skinned character with cross-fades and interruptible one-shots. */
export class RiggedCharacter {
  /** Unit-scaled holder: add things that should scale with the character (bike) here. */
  readonly holder = new Group();
  readonly body: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<ClipName, AnimationAction>();
  private loop: ClipName = 'Idle';
  private active: ClipName | null = null;
  private oneShot: { name: ClipName; left: number } | null = null;
  private frozen = false;
  /** A procedural pose laid over the clip after every mixer update (null = the clip alone). */
  private limbPose: LimbPose | null = null;
  private readonly bones = new Map<string, Object3D | null>();
  /** Each bent bone's pose before the overlay, put back before the next update (a bone the clip does not key would drift). */
  private readonly bent = new Map<Object3D, Quaternion>();
  private static readonly tmpQ = new Quaternion();
  private static readonly tmpE = new Euler();
  private readonly head: Object3D | null;
  /** The drawn head scale: the cast's 0.82 (its heads are modelled 1.2x), or the model's own `headScale` (node extras). */
  private readonly headScale: number;

  private constructor(body: Object3D, clips: readonly AnimationClip[]) {
    this.body = body;
    this.holder.scale.setScalar(RIGGED_SCALE);
    this.holder.add(body);
    this.mixer = new AnimationMixer(body);
    for (const c of clips) this.actions.set(c.name as ClipName, this.mixer.clipAction(c));
    this.head = body.getObjectByName('head') ?? null;
    const own = this.head?.userData?.headScale;
    this.headScale = typeof own === 'number' ? own : ADULT_HEAD_SCALE;
    this.setLoop('Idle', 0);
  }

  static create(
    id: CharacterId | string,
    phase = 0,
    identity?: FighterIdentity,
    look?: string | null,
  ): RiggedCharacter | null {
    const body = assets.instance(`char_${id}`);
    if (!body) return null;
    // a look replaces the seat's jersey hue (the headwear that tells seats apart stays)
    if (look) applyLook(body, look);
    if (identity) applyOutfit(body, id, look ? { ...identity, hueShift: 0 } : identity);
    addRim(body);
    const rc = new RiggedCharacter(body, assets.clips(`char_${id}`));
    rc.mixer.setTime(phase);
    return rc;
  }

  /** Whether the model has this clip (enemy models carry Walk / Windup / Strike / Alert, the hero cast does not). */
  has(name: ClipName): boolean {
    return this.actions.has(name);
  }

  /**
   * An enemy model with a dedicated `Windup` clip draws the punch as two clips: the wind-up (stretched over the sim's
   * wind-up, ending on the extended blow) and the `Strike` follow-through that starts on that pose. The callers keep
   * asking for the generic `Push`; the rig decides (presentation only, no timing is read or changed here).
   */
  private resolve(name: ClipName, windup: boolean): ClipName {
    if (name === 'Push' && this.actions.has('Windup')) return windup ? 'Windup' : 'Strike';
    return name;
  }

  /** A cue pose (e.g. `Alert`): played only if no one-shot is running, so it never cuts a wind-up or a flinch short. */
  playCue(name: ClipName, fade = 0.12): void {
    if (this.oneShot || this.frozen || !this.actions.has(name)) return;
    this.playOnce(name, fade);
  }

  /** Select the looping state clip (Idle/Run/...). A running one-shot finishes first. */
  setLoop(name: ClipName, fade = 0.14, speed = 1): void {
    const a = this.actions.get(name);
    if (!a) return;
    a.timeScale = speed;
    if (name === this.loop && this.active === name) return;
    this.loop = name;
    if (!this.oneShot) this.activate(name, fade);
  }

  playOnce(requested: ClipName, fade = 0.06, speed = 1, windup = false): void {
    const name = this.resolve(requested, windup);
    const a = this.actions.get(name);
    if (!a) return;
    a.setLoop(LoopOnce, 1);
    a.clampWhenFinished = true;
    a.timeScale = speed;
    this.oneShot = { name, left: a.getClip().duration / Math.max(0.05, speed) };
    this.activate(name, fade, true);
  }

  /** A one-shot stretched (or squeezed) to last `seconds` (a wind-up whose blow lands as the clip ends). */
  playOnceOver(requested: ClipName, seconds: number, fade = 0.06): void {
    const name = this.resolve(requested, true);
    const a = this.actions.get(name);
    if (!a) return;
    this.playOnce(name, fade, Math.min(3, Math.max(0.25, a.getClip().duration / Math.max(0.05, seconds))));
  }

  /** Hold the final pose of a clip (deaths); also stops state changes. */
  playFinal(name: ClipName, speed = 1): void {
    if (this.frozen) return;
    this.frozen = true;
    this.playOnce(name, 0.05, speed);
    this.oneShot = null;
  }

  /** Respawn modes: leave a held death pose and return to the looping state clips. */
  revive(): void {
    this.frozen = false;
    this.oneShot = null;
    this.mixer.stopAllAction();
    this.active = null;
    this.activate(this.loop, 0);
  }

  /**
   * Bends bones on top of the playing clip until cleared: the clip supplies the base pose each frame and this is added on
   * top, so nothing accumulates and a null pose returns the character to the clip exactly. Bones the model lacks are skipped.
   */
  setLimbPose(pose: LimbPose | null): void {
    this.limbPose = pose && Object.keys(pose).length > 0 ? pose : null;
  }

  private bone(name: string): Object3D | null {
    let b = this.bones.get(name);
    if (b === undefined) {
      b = this.body.getObjectByName(name) ?? null;
      this.bones.set(name, b);
    }
    return b;
  }

  get current(): ClipName | null {
    return this.active;
  }

  update(dt: number): void {
    if (this.oneShot) {
      this.oneShot.left -= dt;
      if (this.oneShot.left <= 0) {
        this.oneShot = null;
        this.activate(this.loop, 0.12);
      }
    }
    for (const [b, q] of this.bent) b.quaternion.copy(q);
    this.bent.clear();
    this.mixer.update(dt);
    if (this.limbPose) {
      for (const [name, [x, y, z]] of Object.entries(this.limbPose)) {
        const b = this.bone(name);
        if (!b) continue;
        this.bent.set(b, b.quaternion.clone());
        b.quaternion.multiply(RiggedCharacter.tmpQ.setFromEuler(RiggedCharacter.tmpE.set(x, y, z, 'XYZ')));
      }
    }
    this.head?.scale.setScalar(this.headScale);
  }

  private activate(name: ClipName, fade: number, restart = false): void {
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.active ? this.actions.get(this.active) : null;
    if (prev === next && !restart) return;
    const looping = !(
      name === 'Place' ||
      name === 'Kick' ||
      name === 'Throw' ||
      name === 'Push' ||
      name === 'Windup' ||
      name === 'Strike' ||
      name === 'Alert' ||
      name === 'Stumble' ||
      name === 'Lose' ||
      name === 'DieBlast' ||
      name === 'DieVehicle'
    );
    if (!restart && looping) next.setLoop(LoopRepeat, Infinity);
    next.reset().play();
    if (prev && prev !== next) prev.crossFadeTo(next, MathUtils.clamp(fade, 0.02, 1), false);
    else next.setEffectiveWeight(1);
    next.enabled = true;
    this.active = name;
  }
}
