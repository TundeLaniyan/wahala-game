import { describe, expect, it } from 'vitest';
import { LESSONS, emptyProgress } from '../../src/tutorial';
import {
  ACADEMY_SECTIONS,
  sectionProgress,
  startSection,
  unsectionedLessons,
} from '../../src/ui/menu/academyModel';

describe('Learn to Play sections', () => {
  it('every Academy lesson sits in exactly one section and no section names a missing lesson', () => {
    const ids = LESSONS.map((l) => l.id);
    const listed = ACADEMY_SECTIONS.flatMap((s) => s.lessons);
    expect(new Set(listed).size).toBe(listed.length);
    for (const id of listed) expect(ids).toContain(id);
    expect(unsectionedLessons()).toEqual([]);
  });

  it('the first section (Beginner) is the six Beginner lessons, its first three are the first-match path, and the Generator Tactics pilot stays labelled', () => {
    expect(ACADEMY_SECTIONS[0]!.id).toBe('quick');
    expect(ACADEMY_SECTIONS[0]!.title).toBe('Beginner'); // never the name of the Quick Start match (FU2-1)
    expect(ACADEMY_SECTIONS[0]!.lessons).toEqual(LESSONS.slice(0, 6).map((l) => l.id));
    // QUICK START is a City Rumble, so the first-match path is move, place and the Rumble blast, and it ends with the off-ramp
    expect(ACADEMY_SECTIONS[0]!.lessons.slice(0, 3)).toEqual(['move', 'place', 'rumble-blast']);
    expect(LESSONS.filter((l) => l.readyAfter).map((l) => l.id)).toEqual(['rumble-blast']);
    expect(ACADEMY_SECTIONS.find((s) => s.id === 'advanced')!.pilot).toBe(true);
  });

  it('progress counts completed lessons per section; the start section holds the next lesson', () => {
    const p = { ...emptyProgress(), completed: ['move', 'place'] };
    expect(sectionProgress(ACADEMY_SECTIONS[0]!, p)).toEqual({ done: 2, total: 6 });
    expect(startSection(null)).toBe('quick');
    expect(startSection('survival')).toBe('rumble');
    expect(startSection('trap-hidden')).toBe('advanced');
  });
});
