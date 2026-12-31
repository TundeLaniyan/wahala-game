/**
 * The cosmetic player-card banners a player can earn (Career Stage B, first slice). A banner is a COSMETIC: it has no gameplay
 * field at all (no damage, range, speed or defence), and the match server never sees it. The platform stores only the id; the game
 * client draws the art for that id (`src/ui/online/career/banners.tsx`). A banner is granted by the same transaction that records the
 * match whose XP crossed its level, never by a client request.
 */
import type { CareerRules } from './rules';
import { maxLevel } from './rules';

export interface BannerDef {
  /** Stable id: stored in `career_unlocks` and `career_profiles.equipped_banner`. Lower-case letters, digits and underscores. */
  id: string;
  name: string;
  description: string;
  /** The career level at which it is granted. */
  level: number;
}

export const BANNERS: readonly BannerDef[] = [
  {
    id: 'banner_danfo_stripe',
    name: 'Danfo Stripe',
    description: 'Yellow and black bus stripes, straight off a Lagos danfo. Earned at Career Level 3.',
    level: 3,
  },
  {
    id: 'banner_eko_nights',
    name: 'Eko Night Lights',
    description:
      'Lagos after dark: violet sky, lamp-post glow, the city still moving. Earned at Career Level 5.',
    level: 5,
  },
];

export const bannerById = (id: string): BannerDef | undefined => BANNERS.find((b) => b.id === id);

/** Banners whose level is reached at `level`. */
export const bannersAtLevel = (level: number): BannerDef[] => BANNERS.filter((b) => b.level <= level);

/** A banner must be reachable with the rules in force (a catalogue entry above the top level could never be earned). */
export function validateBanners(rules: CareerRules): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const b of BANNERS) {
    if (!/^[a-z0-9_]{3,40}$/.test(b.id)) bad.push(`banner id ${b.id} is not a valid id`);
    if (seen.has(b.id)) bad.push(`banner id ${b.id} is listed twice`);
    seen.add(b.id);
    if (b.level < 2 || b.level > maxLevel(rules))
      bad.push(`banner ${b.id} needs level ${b.level}, which does not exist`);
  }
  return bad;
}
