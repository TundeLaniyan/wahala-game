/**
 * The experimental generators are LOCAL ONLY (docs/CAREER_ARSENAL_STAGE_A.md, decisions CA3, CA4, CA7). These checks hold the
 * line from three sides: no online / server / network source mentions them, the only writer of `Player.arsenal` is the
 * guarded system function, and the HUD chip never shows in an online match.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { defaultBook } from '../src/app/loadouts';
import { toWire } from '../src/online/platform/loadoutSync';
import { createGame } from '../src/sim';

vi.mock('../src/app/session', () => ({
  commands: new Proxy({}, { get: () => () => false }),
}));

const ROOT = join(__dirname, '..');
const walk = (dir: string): string[] => {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const p = join(dir, n);
    if (n === 'node_modules' || n === 'dist') return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : [];
  });
};

describe('experimental generators never reach online play', () => {
  it('no online, network or server source mentions the arsenal, and only the account sync reads the loadout book', () => {
    const files = [
      ...walk(join(ROOT, 'src/net')),
      ...walk(join(ROOT, 'src/online')),
      ...walk(join(ROOT, 'server/src')),
      join(ROOT, 'src/app/remoteMatch.ts'),
    ];
    expect(files.length).toBeGreaterThan(5);
    const mentions = (rule: RegExp) =>
      files.filter((f) => rule.test(readFileSync(f, 'utf8'))).map((f) => f.replace(`${ROOT}/`, ''));
    expect(mentions(/arsenal|setSeatArsenal/i)).toEqual([]);
    // the account copy of the loadouts is the one reader of the local book (next test: no generator choice leaves the device)
    expect(mentions(/wahala\.loadouts|loadoutActions|app\/loadouts/i)).toEqual([
      'src/online/platform/loadoutSync.ts',
    ]);
  });

  it('a loadout saved to the account never carries an experimental generator', () => {
    const book = defaultBook();
    book.slots.forEach((slot, i) => (slot.generator = i % 2 ? 'quickFuse' : 'wideArea'));
    const wire = toWire(book, [], 0);
    expect(wire.slots.map((slot) => slot.generator)).toEqual([
      'standard',
      'standard',
      'standard',
      'standard',
    ]);
    expect(JSON.stringify(wire)).not.toMatch(/quickFuse|wideArea/);
  });

  it('the only writer of Player.arsenal is setSeatArsenal, and it is called only by the app, the AI test harness and tests', () => {
    const writers = walk(join(ROOT, 'src')).filter((f) => /\.arsenal\s*=[^=]/.test(readFileSync(f, 'utf8')));
    expect(writers.map((f) => f.replace(`${ROOT}/`, ''))).toEqual(['src/sim/systems/arsenal.ts']);
    const callers = walk(join(ROOT, 'src'))
      .filter((f) => /setSeatArsenal\(/.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(`${ROOT}/`, ''))
      .sort();
    expect(callers).toEqual([
      'src/ai/headless.ts',
      'src/app/MatchController.ts',
      'src/sim/systems/arsenal.ts',
    ]);
  });

  it('startRemote does not apply a configuration, and resets the local lab state', () => {
    const src = readFileSync(join(ROOT, 'src/app/MatchController.ts'), 'utf8');
    const start = src.indexOf('  startRemote(');
    const end = src.indexOf('\n  private leaveRemote', start);
    const body = src.slice(start, end);
    expect(body.length).toBeGreaterThan(500);
    expect(body).not.toMatch(/applyArsenal|setArsenal|arsenalMine/);
    expect(body).toMatch(/arsenalLab: \{ mine: 'standard'/);
    expect(src.match(/this\.applyArsenal\(/g)).toHaveLength(1); // only the local `start`
  });

  it('a match built the way the server builds one has no experimental seat', () => {
    for (const arenaId of ['danfoBusPark', 'rumbleLagosIsland'] as const) {
      const s = createGame({
        seed: 11,
        arenaId,
        players: ['streetBaller', 'lekkiBoy', 'campusQueen', 'streetBaller'].map((characterId, i) => ({
          name: `P${i}`,
          characterId: characterId as 'streetBaller',
          isBot: i > 0,
          difficulty: 'standard' as const,
        })),
      });
      expect(s.players).toHaveLength(4);
      expect(s.players.every((p) => p.arsenal === undefined)).toBe(true);
    }
  });

  it('the HUD chip is hidden in an online match even if a local test left a configuration behind', async () => {
    const { useGameStore } = await import('../src/app/store');
    const { ArsenalChip } = await import('../src/ui/ArsenalLab');
    const html = () => renderToStaticMarkup(createElement(ArsenalChip));
    // server rendering reads the store's initial snapshot (the same trick as tests/ui/menuScreens.test.ts)
    const set = (online: boolean) =>
      Object.assign(useGameStore.getInitialState(), {
        online,
        arsenalLab: { mine: 'quickFuse', bots: false },
      });
    set(false);
    expect(html()).toContain('arsenal-chip');
    set(true);
    expect(html()).toBe('');
  });
});
