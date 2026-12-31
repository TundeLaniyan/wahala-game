/**
 * Outfit looks (assets/fighterLooks.ts): colours only, repaired in the local book, worn only when the account says they are
 * owned, and every colour swap names a colour the hero's model really has.
 */
import { readFileSync } from 'node:fs';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Color } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIGHTER_LOOKS, LOOK_UNLOCK_LEVEL, looksOf } from '../../src/assets/fighterLooks';
import { TEAM_COLORS } from '../../src/assets/palette';
import { editLoadout, saveLoadout } from '../../src/app/loadoutActions';
import { onLoadoutSaved } from '../../src/app/loadoutSyncPort';
import { effectiveLook, repairBook } from '../../src/app/loadouts';
import { useGameStore } from '../../src/app/store';
import { cosmeticById } from '../../src/cosmetics';
import { applyLook, swapColours } from '../../src/render/assets/outfit';
import { CHARACTER_IDS } from '../../src/sim';

describe('the look table', () => {
  it('gives each hero two looks, unlocked at 2/4/6 and then 8/10/12, all in the cosmetic catalogue', () => {
    for (const c of CHARACTER_IDS) expect(looksOf(c)).toHaveLength(2);
    expect(CHARACTER_IDS.map((c) => LOOK_UNLOCK_LEVEL[looksOf(c)[0]!.id]).sort((a, b) => a - b)).toEqual([
      2, 4, 6,
    ]);
    expect(CHARACTER_IDS.map((c) => LOOK_UNLOCK_LEVEL[looksOf(c)[1]!.id]).sort((a, b) => a - b)).toEqual([
      8, 10, 12,
    ]);
    for (const l of FIGHTER_LOOKS) {
      expect(l.id).toMatch(/^[a-z0-9_]{3,40}$/);
      expect(cosmeticById(l.id)).toMatchObject({ kind: 'fighterSkin', appliesTo: l.fighter, name: l.name });
    }
  });

  it('never dresses a torso in a team colour', () => {
    const near = (a: number, b: number): boolean =>
      [16, 8, 0].every((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) < 48);
    for (const l of FIGHTER_LOOKS)
      for (const s of l.swaps) for (const team of TEAM_COLORS) expect(near(s.to, team), l.id).toBe(false);
  });

  it('every swap names a vertex colour of that material in the hero model', () => {
    for (const look of FIGHTER_LOOKS) {
      const file = readFileSync(`src/assets/models/char_${look.fighter}.glb`);
      const jsonLength = file.readUInt32LE(12);
      const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
      const bin = file.subarray(28 + jsonLength);
      const coloursOf = (material: string): number[][] =>
        gltf.meshes.flatMap((m: { primitives: { material: number; attributes: Record<string, number> }[] }) =>
          m.primitives
            .filter((p) => gltf.materials[p.material].name === material)
            .flatMap((p) => {
              const a = gltf.accessors[p.attributes.COLOR_0!];
              const view = gltf.bufferViews[a.bufferView];
              const bytes = a.componentType === 5126 ? 4 : a.componentType === 5123 ? 2 : 1;
              const stride = view.byteStride ?? bytes * (a.type === 'VEC4' ? 4 : 3);
              const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
              return Array.from({ length: a.count }, (_, i) =>
                [0, 1, 2].map((k) => {
                  const at = start + i * stride + k * bytes;
                  if (bytes === 4) return bin.readFloatLE(at);
                  return bytes === 2 ? bin.readUInt16LE(at) / 65535 : bin.readUInt8(at) / 255;
                }),
              );
            }),
        );
      for (const swap of look.swaps) {
        const colours = coloursOf(swap.material);
        const geometry = new BufferGeometry();
        geometry.setAttribute('color', new Float32BufferAttribute(colours.flat(), 3));
        const out = swapColours(geometry, [swap]).getAttribute('color');
        const changed = colours.filter(
          (c, i) =>
            Math.abs(out.getX(i) - c[0]!) > 0.002 ||
            Math.abs(out.getY(i) - c[1]!) > 0.002 ||
            Math.abs(out.getZ(i) - c[2]!) > 0.002,
        );
        expect(changed.length, `${look.id} ${swap.from.toString(16)}`).toBeGreaterThan(50);
      }
    }
  });

  it('recolours a copy: the model’s own geometry and material are never written', () => {
    const geometry = new BufferGeometry();
    const jersey = new Color(0x1ca256);
    const trim = new Color(0xf4f2ec);
    geometry.setAttribute(
      'color',
      new Float32BufferAttribute([jersey.r, jersey.g, jersey.b, trim.r, trim.g, trim.b], 3),
    );
    const material = new MeshStandardMaterial();
    material.name = 'cloth';
    const mesh = new Mesh(geometry, material);
    const body = new Group().add(mesh);
    applyLook(body, 'skin_baller_night_court');
    expect(mesh.geometry).not.toBe(geometry);
    expect(geometry.getAttribute('color').getX(0)).toBeCloseTo(jersey.r, 5);
    expect(mesh.geometry.getAttribute('color').getX(0)).toBeCloseTo(new Color(0x34327a).r, 5);
    expect(mesh.geometry.getAttribute('color').getX(1)).toBeCloseTo(trim.r, 5); // trim unchanged
    const same = mesh.geometry;
    applyLook(body, 'skin_not_there');
    expect(mesh.geometry).toBe(same);
  });
});

describe('looks in the local loadout book', () => {
  const slot = (look: unknown, fighter = 'lekkiBoy') => ({
    name: 'Mine',
    fighter,
    generator: 'standard',
    look,
  });

  it('keeps a real look of the slot’s fighter and repairs anything else to the default', () => {
    const book = repairBook(
      {
        version: 1,
        active: 0,
        slots: [slot('skin_lekki_lagoon'), slot('skin_baller_night_court'), slot('gold'), slot(undefined)],
      },
      'streetBaller',
    );
    expect(book.slots.map((s) => s.look)).toEqual(['skin_lekki_lagoon', 'default', 'default', 'default']);
    expect(book.slots[0]!.name).toBe('Mine'); // the rest of an old save loads unchanged
  });

  it('wears a look only while it is owned', () => {
    const l = repairBook({ slots: [slot('skin_lekki_lagoon')] }, 'lekkiBoy').slots[0]!;
    expect(effectiveLook(l, [])).toBe('default');
    expect(effectiveLook(l, ['skin_lekki_lagoon'])).toBe('skin_lekki_lagoon');
  });

  describe('editing', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      onLoadoutSaved(null);
      vi.useRealTimers();
    });

    it('drops the look when the fighter changes, and announces every save', () => {
      const saved = vi.fn();
      onLoadoutSaved(saved);
      editLoadout({ fighter: 'lekkiBoy', look: 'skin_lekki_lagoon' });
      expect(useGameStore.getState().loadouts.draft.look).toBe('skin_lekki_lagoon');
      saveLoadout();
      expect(saved).toHaveBeenLastCalledWith(useGameStore.getState().loadouts.book);
      editLoadout({ fighter: 'campusQueen' });
      expect(useGameStore.getState().loadouts.draft.look).toBe('default');
    });
  });
});
