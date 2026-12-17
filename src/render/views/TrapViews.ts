import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Group,
  TorusGeometry,
} from 'three';
import { oilSlickTexture, potholeTexture } from '../textures';
import type { FrameContext, View } from './types';

/**
 * Live floor traps (early traps and the mandatory endgame waves): a broken-tarmac pothole with
 * rubble and caution dashes, or a glossy amber oil spill with a rainbow sheen. Rebuilt whenever the set of live traps changes (a wave goes
 * live, a Crush block buries one). Telegraphs are drawn by OverlayViews.
 */
export class TrapViews implements View {
  readonly group = new Group();
  private readonly holes: InstancedMesh;
  private readonly oil: InstancedMesh;
  private readonly rubble: InstancedMesh;
  /** The raised, broken lip round each pothole: real height, so it catches light and casts a shadow into the hole. */
  private readonly lip: InstancedMesh;
  private key = '';
  private readonly oilMat: MeshStandardMaterial;
  private readonly tmp = new Object3D();
  private readonly owned: { dispose(): void }[] = [];

  constructor(capacity: number) {
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const holeMat = new MeshStandardMaterial({
      map: potholeTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const oilTex = oilSlickTexture();
    const oilMat = new MeshStandardMaterial({
      map: oilTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.08,
      metalness: 0.35,
      // the slick's own colours glow a little (rainbow sheen, bright wet rim): wet oil throws light back, so it stays a glossy
      // shape in a dark arena instead of a dim brown patch
      emissive: 0xffffff,
      emissiveMap: oilTex,
      emissiveIntensity: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const chunk = new BoxGeometry(0.1, 0.05, 0.08);
    const chunkMat = new MeshStandardMaterial({ color: 0x9a8f80, roughness: 0.95 });
    // the lip: a low ridge of broken tarmac (3D, so a pothole is a recess in the road and not a painted disc)
    const ridge = new TorusGeometry(0.36, 0.035, 5, 18).rotateX(Math.PI / 2).scale(1, 0.9, 0.92);
    const ridgeMat = new MeshStandardMaterial({ color: 0x8b8274, roughness: 0.95 });
    this.lip = new InstancedMesh(ridge, ridgeMat, capacity);
    this.lip.castShadow = true;
    this.lip.receiveShadow = true;
    this.lip.count = 0;
    this.oilMat = oilMat;
    this.holes = new InstancedMesh(plane, holeMat, capacity);
    this.oil = new InstancedMesh(plane, oilMat, capacity);
    this.rubble = new InstancedMesh(chunk, chunkMat, capacity * 6);
    for (const m of [this.holes, this.oil]) {
      m.receiveShadow = true;
      m.renderOrder = 2;
      m.count = 0;
    }
    this.rubble.castShadow = true;
    this.rubble.count = 0;
    this.owned.push(plane, holeMat, oilMat, chunk, chunkMat, ridge, ridgeMat);
    this.group.add(this.holes, this.oil, this.rubble, this.lip);
  }

  update(ctx: FrameContext): void {
    const { state, layout } = ctx;
    // a slow wet shimmer keeps the slick readable (and alive) from the whole-arena camera
    this.oilMat.emissiveIntensity = 0.42 + 0.14 * Math.sin(ctx.time * 2.6);
    const entries = Object.entries(state.floorHazards);
    const key = entries.map(([k, v]) => `${k}${v[0]}`).join(',');
    if (key === this.key) return;
    this.key = key;
    let nh = 0;
    let no = 0;
    let nr = 0;
    let nl = 0;
    const t = this.tmp;
    const m = new Matrix4();
    for (const [k, kind] of entries) {
      const i = Number(k);
      const x = layout.wx(i % state.width);
      const z = layout.wz(Math.floor(i / state.width));
      const spin = ((i * 2.399) % (Math.PI * 2)) - Math.PI;
      t.position.set(x, 0.012, z);
      // the slick may turn any way; a pothole's shading is lit from one side, so it is never turned (docs/CAREER_ARSENAL_HAZARDS.md)
      t.rotation.set(0, kind === 'oil' ? spin : 0, 0);
      t.scale.setScalar(kind === 'oil' ? 1.08 : 0.98);
      t.updateMatrix();
      if (kind === 'oil') this.oil.setMatrixAt(no++, t.matrix);
      else {
        this.holes.setMatrixAt(nh++, t.matrix);
        t.position.set(x, 0.03, z);
        t.rotation.set(0, spin, 0);
        t.scale.set(1, 1, 1);
        t.updateMatrix();
        this.lip.setMatrixAt(nl++, t.matrix);
        for (let c = 0; c < 6; c++) {
          const a = spin + (c * Math.PI * 2) / 6 + (i % 5) * 0.3;
          const d = 0.4 + ((i * 7 + c * 13) % 10) / 100;
          t.position.set(x + Math.cos(a) * d, 0.025, z + Math.sin(a) * d);
          t.rotation.set(0.2 * c, a * 1.7, 0.15);
          t.scale.setScalar(0.7 + ((c * 37 + i) % 7) / 10);
          t.updateMatrix();
          this.rubble.setMatrixAt(nr++, m.copy(t.matrix));
        }
      }
    }
    this.holes.count = nh;
    this.oil.count = no;
    this.rubble.count = nr;
    this.lip.count = nl;
    for (const im of [this.holes, this.oil, this.rubble, this.lip]) im.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const im of [this.holes, this.oil, this.rubble, this.lip]) im.dispose();
    for (const o of this.owned) o.dispose();
  }
}
