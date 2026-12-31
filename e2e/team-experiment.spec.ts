/**
 * The team-combat experiment (docs/TEAM_COMBAT_EXPERIMENT.md) in the REAL game on a landscape phone: Squad Skirmish and
 * Hold the Junction start from the Test Lab as real Team Rumble matches with the right fighters, squads, spawns and
 * rules; the same-target lockout A / B / C is chosen on the card and switched live from the pause menu without a rebuild;
 * the normal menu never offers any of it.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { inMatch } from './helpers';

const LAB = './?debug&q=low&seed=7&noattract&testlab=1';

const sim = (page: Page, read: string): Promise<any> =>
  page.evaluate(`(() => { const s = window.__WAHALA__.getState(); return ${read}; })()`);

async function startLab(page: Page, entry: string, profile?: 'A' | 'B' | 'C'): Promise<void> {
  await page.goto(LAB);
  await expect(page.getByTestId('testlab-home')).toBeVisible();
  await page.getByTestId(`testlab-entry-${entry}`).tap();
  if (profile) await page.getByTestId(`experiment-profile-${profile}`).tap();
  await page.getByTestId('testlab-start').tap();
  await inMatch(page);
}

test.describe('Team combat experiment', () => {
  test.beforeEach(async ({ browserName: _b }, info) => {
    test.skip(info.project.name !== 'mobile', 'one phone-sized project is enough');
  });

  test('Squad Skirmish: 16 fighters, four squads of four, same-target lockout A (baseline)', async ({
    page,
  }) => {
    await startLab(page, 'teamSquadSkirmish');
    expect(await sim(page, 's.players.length')).toBe(16);
    expect(await sim(page, 's.settings.teamFormat')).toBe('squad');
    expect(await sim(page, 's.settings.combatProfile')).toBe('baseline');
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(180);
    expect(await sim(page, 's.config.skills.controlGuard ?? null')).toBeNull();
    const sizes = await sim(page, '[0,1,2,3].map(t => s.players.filter(p => p.team === t).length)');
    expect(sizes).toEqual([4, 4, 4, 4]);
    expect(await sim(page, 's.settings.friendlyFire')).toBe(false);
    expect(await sim(page, 's.junction ?? null')).toBeNull();
  });

  test('team marks: a triangle over each ally, a diamond over each rival, a dashed ring under rivals', async ({
    page,
  }) => {
    await startLab(page, 'teamSquadSkirmish');
    const marks = await page.evaluate(() => {
      const scene = (window as any).__WAHALA__.renderer().scene;
      const out = { total: 0, ally: 0, rival: 0 };
      scene.traverse((o: any) => {
        if (!o.isSprite || o.renderOrder !== 34) return;
        out.total++;
        if (o.scale.x === 0.4) out.ally++;
        else out.rival++;
      });
      return out;
    });
    // 16 fighters: you carry no mark; three allies and twelve rivals do
    expect(marks).toEqual({ total: 15, ally: 3, rival: 12 });
  });

  test('Hold the Junction: 8 fighters, two teams of four, a capture zone, lockout C from the card', async ({
    page,
  }) => {
    await startLab(page, 'teamHoldJunction', 'C');
    expect(await sim(page, 's.players.length')).toBe(8);
    expect(await sim(page, 's.settings.teamFormat')).toBe('junction');
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(90);
    expect(
      await sim(
        page,
        '[s.config.skills.attacks.shove.targetLockoutTicks, s.config.skills.attacks.daze.targetLockoutTicks]',
      ),
    ).toEqual([120, 150]);
    expect(await sim(page, 's.config.skills.controlGuard.freeTicks')).toBe(30);
    const sizes = await sim(page, '[0,1].map(t => s.players.filter(p => p.team === t).length)');
    expect(sizes).toEqual([4, 4]);
    expect(await sim(page, 's.junction.zone.length')).toBe(4);
    expect(await sim(page, 's.junction.points')).toEqual([0, 0]);
  });

  test('the same-target lockout switches live from the pause menu, with no restart', async ({ page }) => {
    await startLab(page, 'teamSquadSkirmish');
    const before = await sim(page, 's.players.map(p => p.x + "," + p.y).join("|")');
    await page.getByTestId('pause-button').tap();
    await expect(page.getByTestId('pause-overlay')).toBeVisible();
    await page.getByTestId('experiment-profile-B').tap();
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(120);
    await page.getByTestId('experiment-profile-C').tap();
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(90);
    await page.getByTestId('experiment-profile-A').tap();
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(180);
    expect(await sim(page, 's.config.skills.controlGuard ?? null')).toBeNull();
    // same match: nobody was moved or respawned by the switch
    expect(await sim(page, 's.players.map(p => p.x + "," + p.y).join("|")')).toBe(before);
  });

  test('the baseline 16 v 16 keeps its 32 fighters and the normal menu offers no experiment', async ({
    page,
  }) => {
    await startLab(page, 'teamRumbleBaseline', 'B');
    expect(await sim(page, 's.players.length')).toBe(32);
    expect(await sim(page, 's.settings.game')).toBe('team');
    expect(await sim(page, 's.settings.teamFormat')).toBe('rumble');
    expect(await sim(page, 's.config.skills.attacks.push.targetLockoutTicks')).toBe(120);
    await page.goto('./?debug&q=low&seed=7&noattract');
    await expect(page.getByTestId('experiment-setup')).toHaveCount(0);
  });
});
