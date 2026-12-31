/**
 * Alternative outfit looks of the three heroes: material recolours of the existing hero models, applied at load time by the
 * render layer (`render/assets/outfit.ts`). PURELY COSMETIC: no geometry, silhouette, hitbox, stat or rule changes, and no
 * brand or real person. The same table is read by the menu (names, requirement), the renderer (colours), the catalogue
 * (`src/cosmetics`) and the player platform (which alone decides who owns a look). Pure data: only a type import.
 *
 * Torso colours stay away from the team colours (bright green, white, yellow, red) so a look can never read as a team kit.
 */
import type { CharacterId } from '../sim/types';

/** THE unlock table: the Career level at which the platform grants each look (first looks 2/4/6, second 8/10/12). */
export const LOOK_UNLOCK_LEVEL = {
  skin_baller_night_court: 2,
  skin_queen_indigo_lecture: 4,
  skin_lekki_lagoon: 6,
  skin_baller_harmattan_run: 8,
  skin_queen_plum_afterglow: 10,
  skin_lekki_midnight: 12,
} as const;

export type LookId = keyof typeof LOOK_UNLOCK_LEVEL;

/** Vertex colour `from` of the named material becomes `to` (both sRGB 0xRRGGBB, as the model generator wrote them). */
export interface ColourSwap {
  material: 'cloth' | 'pattern';
  from: number;
  to: number;
}

export interface FighterLook {
  /** Stable id: lower-case letters, digits and underscores (stored by the platform). */
  id: LookId;
  fighter: CharacterId;
  name: string;
  description: string;
  /** Top and bottom colours of the menu swatch. */
  swatch: readonly [number, number];
  swaps: readonly ColourSwap[];
  /** Multiplies a printed (textured) material, to shift the print's colours. */
  tint?: { material: 'pattern'; color: number };
}

export const FIGHTER_LOOKS: readonly FighterLook[] = [
  {
    id: 'skin_baller_night_court',
    fighter: 'streetBaller',
    name: 'Night Court',
    description: 'Deep indigo jersey, ink shorts.',
    swatch: [0x34327a, 0x17182a],
    swaps: [
      { material: 'cloth', from: 0x1ca256, to: 0x34327a },
      { material: 'cloth', from: 0x31343d, to: 0x17182a },
    ],
  },
  {
    id: 'skin_baller_harmattan_run',
    fighter: 'streetBaller',
    name: 'Harmattan Run',
    description: 'Dust-brown jersey over faded olive shorts.',
    swatch: [0x9a6438, 0x555a3c],
    swaps: [
      { material: 'cloth', from: 0x1ca256, to: 0x9a6438 },
      { material: 'cloth', from: 0x31343d, to: 0x555a3c },
    ],
  },
  {
    id: 'skin_queen_indigo_lecture',
    fighter: 'campusQueen',
    name: 'Indigo Lecture',
    description: 'Indigo cargos and a cool-toned print jacket.',
    swatch: [0x4a55a0, 0x32477c],
    swaps: [{ material: 'cloth', from: 0x66744d, to: 0x32477c }],
    tint: { material: 'pattern', color: 0x9aa6ff },
  },
  {
    id: 'skin_queen_plum_afterglow',
    fighter: 'campusQueen',
    name: 'Plum Afterglow',
    description: 'Plum cargos and a warm rose print jacket.',
    swatch: [0xb0607c, 0x6a2f62],
    swaps: [
      { material: 'cloth', from: 0x66744d, to: 0x6a2f62 },
      { material: 'cloth', from: 0x494d54, to: 0x241d2b },
    ],
    tint: { material: 'pattern', color: 0xff9ab4 },
  },
  {
    id: 'skin_lekki_lagoon',
    fighter: 'lekkiBoy',
    name: 'Lagoon Breeze',
    description: 'Teal resort shirt and sand chinos.',
    swatch: [0x147480, 0xa98c60],
    swaps: [
      { material: 'pattern', from: 0x8b214f, to: 0x147480 },
      { material: 'cloth', from: 0x2a3458, to: 0xa98c60 },
    ],
  },
  {
    id: 'skin_lekki_midnight',
    fighter: 'lekkiBoy',
    name: 'Midnight Linen',
    description: 'Charcoal shirt over dusk-violet chinos.',
    swatch: [0x26262f, 0x5b4a82],
    swaps: [
      { material: 'pattern', from: 0x8b214f, to: 0x26262f },
      { material: 'cloth', from: 0x2a3458, to: 0x5b4a82 },
    ],
  },
];

/** The swatch of each hero's own look. */
export const DEFAULT_SWATCH: Readonly<Record<CharacterId, readonly [number, number]>> = {
  streetBaller: [0x1ca256, 0x31343d],
  campusQueen: [0x4c6a5a, 0x66744d],
  lekkiBoy: [0x8b214f, 0x2a3458],
};

export const lookById = (id: unknown): FighterLook | null => FIGHTER_LOOKS.find((l) => l.id === id) ?? null;

/** The looks of one fighter, in unlock order. */
export const looksOf = (fighter: CharacterId): FighterLook[] =>
  FIGHTER_LOOKS.filter((l) => l.fighter === fighter).sort(
    (a, b) => LOOK_UNLOCK_LEVEL[a.id] - LOOK_UNLOCK_LEVEL[b.id],
  );

/** Looks the given Career level has reached. */
export const looksAtLevel = (level: number): FighterLook[] =>
  FIGHTER_LOOKS.filter((l) => LOOK_UNLOCK_LEVEL[l.id] <= level);

export const lookRequirement = (id: LookId): string => `Career level ${LOOK_UNLOCK_LEVEL[id]}, online`;
