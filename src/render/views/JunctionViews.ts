import { Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { TEAM_COLORS } from '../../assets/palette';
import { zoneTexture } from '../textures';
import type { FrameContext, View } from './types';

const EMPTY_COLOR = 0xffffff;
const CONTESTED_COLOR = 0xff7a1a;

/**
 * HOLD THE JUNCTION (docs/TEAM_COMBAT_EXPERIMENT.md, decision TC6): the capture zone drawn on the floor. Presentation only;
 * the simulation owns who holds it (`state.junction`). Held = a solid border in the holder's colour, contested = a dashed
 * orange border that pulses, empty = a dotted white border; four corner posts carry the same colour so the zone can be
 * found from across the board. Only a match with a junction builds this view.
 */
export class JunctionViews implements View {
  readonly group = new Group();
  private readonly floor: Mesh;
  private readonly material: MeshBasicMaterial;
  private readonly posts: Mesh[] = [];
  private shown = '';

  constructor() {
    this.material = new MeshBasicMaterial({
      map: zoneTexture('dotted'),
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    const geo = new PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.floor = new Mesh(geo, this.material);
    this.floor.renderOrder = 6;
    this.floor.frustumCulled = false;
    this.group.add(this.floor);
    const post = new CylinderGeometry(0.07, 0.07, 1.3, 8);
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(post, new MeshBasicMaterial({ color: EMPTY_COLOR, fog: false }));
      m.position.y = 0.65;
      this.posts.push(m);
      this.group.add(m);
    }
  }

  update(ctx: FrameContext): void {
    const j = ctx.state.junction;
    this.group.visible = !!j;
    if (!j) return;
    const [x0, y0, x1, y1] = j.zone;
    const { layout, time } = ctx;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const cx = (layout.wx(x0) + layout.wx(x1)) / 2;
    const cz = (layout.wz(y0) + layout.wz(y1)) / 2;
    this.floor.position.set(cx, 0.05, cz);
    this.floor.scale.set(w, 1, h);
    this.posts[0]!.position.x = cx - w / 2;
    this.posts[0]!.position.z = cz - h / 2;
    this.posts[1]!.position.x = cx + w / 2;
    this.posts[1]!.position.z = cz - h / 2;
    this.posts[2]!.position.x = cx - w / 2;
    this.posts[2]!.position.z = cz + h / 2;
    this.posts[3]!.position.x = cx + w / 2;
    this.posts[3]!.position.z = cz + h / 2;
    const kind = j.holder >= 0 ? 'solid' : j.holder === -2 ? 'dashed' : 'dotted';
    const color =
      j.holder >= 0
        ? (TEAM_COLORS[j.holder % TEAM_COLORS.length] ?? EMPTY_COLOR)
        : j.holder === -2
          ? CONTESTED_COLOR
          : EMPTY_COLOR;
    const key = `${kind}${color}`;
    if (key !== this.shown) {
      this.shown = key;
      this.material.map = zoneTexture(kind);
      this.material.needsUpdate = true;
      this.material.color.set(new Color(color));
      for (const p of this.posts) (p.material as MeshBasicMaterial).color.set(new Color(color));
    }
    // contested: the whole mark pulses so it cannot be mistaken for a held zone at a glance
    this.material.opacity =
      j.holder === -2 ? 0.55 + 0.4 * Math.abs(Math.sin(time * 5)) : j.holder >= 0 ? 0.95 : 0.7;
  }

  dispose(): void {
    this.floor.geometry.dispose();
    this.material.dispose();
    for (const p of this.posts) (p.material as MeshBasicMaterial).dispose();
    this.posts[0]?.geometry.dispose();
  }
}
