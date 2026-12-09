/**
 * The game is developed on Linux and run on macOS, whose default file system ignores letter case. Two tracked modules in one folder whose names
 * differ only by case (`hudRail.ts` next to `HudRail.tsx`) make `import './HudRail'` resolve to the wrong file there (the Mac build of the
 * private-beta tunnel failed on exactly this pair). No two tracked files may share a case-insensitive module stem in one folder.
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('repository portability (case-insensitive file systems)', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);

  it('no two tracked paths differ only by letter case', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const f of files) {
      const k = f.toLowerCase();
      const other = seen.get(k);
      if (other !== undefined) clashes.push(`${other} <-> ${f}`);
      else seen.set(k, f);
    }
    expect(clashes).toEqual([]);
  });

  it('no two source modules in one folder share a case-insensitive stem (an extensionless import would be ambiguous)', () => {
    const byStem = new Map<string, string[]>();
    for (const f of files) {
      const m = /^(.*)\.(?:ts|tsx|js|jsx|mjs|cjs)$/.exec(f);
      if (!m || /\.d\.ts$/.test(f)) continue;
      const key = m[1]!.toLowerCase();
      byStem.set(key, [...(byStem.get(key) ?? []), f]);
    }
    const clashes = [...byStem.values()].filter(
      (v) => v.length > 1 && new Set(v.map((x) => x.replace(/\.[^.]+$/, ''))).size > 1,
    );
    expect(clashes).toEqual([]);
  });
});
