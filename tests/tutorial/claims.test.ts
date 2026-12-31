/**
 * What the lessons CLAIM must stay true of what the game DOES (tutorial UX audit). A lesson can pass every practice test and
 * still teach something false: this file ties the numbers and rules in lesson text to the live config and to the real
 * blast mode each lesson runs on, so a change to a rule (or a lesson) that makes the text lie fails here.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTERS, SKILL_DEFS } from '../../src/sim';
import { DEFAULT_CONFIG, RUMBLE_ECONOMY, TICK_RATE } from '../../src/sim/config';
import { LESSONS, COURSES } from '../../src/tutorial';
import type { Lesson } from '../../src/tutorial';

const byId = (id: string): Lesson => LESSONS.find((l) => l.id === id)!;
const seconds = (ticks: number): number => ticks / TICK_RATE;

describe('every lesson names the rules it teaches, and runs on them', () => {
  for (const l of LESSONS) {
    it(`${l.id}: badge ${l.rules ?? 'all'} matches the blast its practice and demo really use`, () => {
      const rules = l.rules ?? 'all';
      for (const build of [() => l.practice.build('streetBaller'), () => l.demo.build()]) {
        const mode = build().config.generator.blastMode;
        if (rules === 'rumble') expect(mode, 'City Rumble lessons run the round blast').toBe('radial');
        if (rules === 'junction') expect(mode, 'Junction Blast lessons run the plus').not.toBe('radial');
      }
    });
  }

  it('a claim that only holds for the plus ("never diagonal") can never sit under a lesson that is not Junction Blast', () => {
    for (const l of LESSONS) {
      if (/never goes diagonal|diagonal is safe|diagonal.{0,20}safe/i.test(l.facts.join(' ') + l.summary)) {
        // a lesson may MENTION the plus in order to contrast it, but only a Junction Blast lesson may teach it as the rule
        expect(l.rules, `${l.id} states the plus rule`).toBe('junction');
      }
    }
  });

  it('every course is used and every lesson belongs to a known course', () => {
    const ids = new Set(COURSES.map((c) => c.id));
    for (const l of LESSONS) expect(ids.has(l.course), l.id).toBe(true);
    for (const c of COURSES)
      expect(
        LESSONS.some((l) => l.course === c.id),
        c.id,
      ).toBe(true);
  });
});

describe('numbers in lesson text match the config', () => {
  const g = DEFAULT_CONFIG.generator;
  const r = RUMBLE_ECONOMY.generator;

  it('the fuse is about 3 seconds', () => {
    expect(seconds(g.fuseTicks)).toBe(3);
    expect(byId('place').facts.join(' ')).toMatch(/about 3 seconds/);
  });

  it('Extra Socket caps: Junction Blast 6, City Rumble start 2 and reach 3', () => {
    const t = byId('multiple').facts.join(' ');
    expect(t).toContain(`up to ${g.maxCapacity}`);
    expect(t).toContain(`start with ${r.baseCapacity}`);
    expect(t).toContain(`reach ${r.maxCapacity}`);
  });

  it('Petrol caps: Junction Blast 8, City Rumble 5', () => {
    const t = byId('range').facts.join(' ');
    expect(t).toContain(`up to ${g.maxRange}`);
    expect(t).toContain(`up to ${r.maxRange}`);
  });

  it('the remote failsafe is 20 seconds', () => {
    expect(seconds(g.remoteFailsafeTicks)).toBe(20);
    expect(byId('remote').facts.join(' ')).toMatch(/after 20 seconds/);
  });

  it('Mechanic Gloves send a generator 3 tiles', () => {
    expect(DEFAULT_CONFIG.contact.punchDistance).toBe(3);
    expect(byId('punch').facts.join(' ')).toMatch(/flies 3 tiles/);
  });

  it('Wahala Crush starts at 0:45', () => {
    expect(seconds(DEFAULT_CONFIG.crush.startRemainingTicks)).toBe(45);
    expect(byId('crush').facts.join(' ')).toMatch(/0:45/);
  });

  it('City Rumble starts with two generators and the survival lesson asks for the third', () => {
    const s = byId('survival').practice.build('streetBaller');
    expect(s.players[0]!.capacity).toBe(r.baseCapacity);
    const ask = byId('survival').practice.tasks.find((t) => t.id === 'use')!;
    expect(ask.instruction).toMatch(/three/);
    expect(r.maxCapacity).toBeGreaterThan(r.baseCapacity); // the Extra Socket reward has a slot to fill
  });
});

describe('Button B lesson names the real fighter attacks', () => {
  it('Street Baller punches, Lekki Boy daze-punches, Campus Queen shoves', () => {
    const t = byId('melee').facts.join(' ');
    const name = (id: 'streetBaller' | 'lekkiBoy' | 'campusQueen') => SKILL_DEFS[CHARACTERS[id].skill].name;
    expect(name('streetBaller')).toBe('Punch');
    expect(name('lekkiBoy')).toBe('Daze Punch');
    expect(name('campusQueen')).toBe('Shove');
    expect(t).toContain('Street Baller throws a fast Punch');
    expect(t).toContain('Lekki Boy a slower Daze Punch');
    expect(t).toContain('Campus Queen a Shove');
  });

  it('never teaches that a hit replaces a generator elimination', () => {
    const t = byId('melee').facts.join(' ');
    expect(t).toMatch(/never knocks anyone out by itself/);
    expect(t).toMatch(/generators do the eliminating/);
  });

  it('the Mechanic Gloves lesson is not titled "Punch" (the fighters\' Button B attack)', () => {
    expect(byId('punch').title).not.toMatch(/^Punch/);
  });
});
