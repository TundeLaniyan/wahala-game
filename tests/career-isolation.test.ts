/**
 * Career (Stage B) is cosmetic and server-side: nothing in the simulation, the AI or the match protocol knows about XP, levels or
 * banners, and the banner catalogue carries no gameplay field. A change that leaks career into the rules fails here.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BANNER_IDS } from '../src/ui/online/career/banners';

const ROOT = join(__dirname, '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** Code only: a comment may say what a future layer could read. */
const code = (p: string): string =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.(ts|tsx)$/.test(n)) out.push(rel);
  }
  return out;
}

describe('career is isolated from the game rules', () => {
  it.each(['src/sim', 'src/ai', 'src/net'])(
    '%s never mentions career, XP, banners or the platform',
    (dir) => {
      for (const f of walk(dir))
        expect(code(f), f).not.toMatch(/\bcareer|\bxp\b|banner_|equippedBanner|rulesVersion/i);
    },
  );

  it('the online flow and protocol stay free of progression words (the quick-play ticket is only an opaque string)', () => {
    // field and message names only (a comment may say what a future layer could read)
    expect(code('src/net/protocol.ts')).not.toMatch(/\b(xp|reward|career|banner|level)\w*\??\s*:/i);
    expect(read('src/app/rumbleOnlineFlow.ts')).not.toMatch(/progression|profile|reward|career|\bxp\b/i);
  });

  it('the match server never imports the progression layer, a database or the filesystem', () => {
    for (const f of walk('server/src'))
      expect(read(f), f).not.toMatch(/from ['"][^'"]*(career|player-platform|pg|node:fs)['"]/);
  });

  it('the client banner ids are exactly the platform catalogue, and carry only cosmetic data', () => {
    const platform = read('player-platform/src/career/banners.ts');
    const ids = [...platform.matchAll(/id: '(banner_[a-z_]+)'/g)].map((m) => m[1]);
    expect([...ids].sort()).toEqual([...BANNER_IDS].sort());
    // the only fields a catalogue entry has
    const block = platform.slice(
      platform.indexOf('export const BANNERS'),
      platform.indexOf('export const bannerById'),
    );
    const keys = new Set([...block.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]));
    expect([...keys].sort()).toEqual(['description', 'id', 'level', 'name']);
  });

  it('banner art is plain inline SVG: no remote image, script or font', () => {
    const art = read('src/ui/online/career/banners.tsx');
    expect(art).not.toMatch(/https?:\/\/|<image|<script|@import|url\(["']?http/);
  });
});
