/**
 * City Rumble blasts are round. Every other beginner lesson teaches Junction Blast (the plus), but the Home screen's
 * QUICK START is always a City Rumble, so a first-time player's first real match uses the disc: every tile inside a
 * radius (diagonals included) burns, and walls cast a shadow (`systems/blastShape.ts`, decisions RE-B1..B6). This
 * lesson runs on the real Free-for-All / Last Player Standing rules (`game: 'survival'` = the Rumble economy and the
 * radial blast); nothing is faked. It is the third beginner lesson, and finishing it is enough for a first match
 * (`readyAfter`).
 */
import { previewBlast } from '../../sim';
import type { CharacterId } from '../../sim';
import { eliminatedBy, survivedOwnBlast, tip } from '../practice';
import { place, untilEvent, wait, walk } from '../script';
import type { Lesson } from '../types';
import { demoBoard, dummy, markAt, practiceBoard, rivalOf } from './common';

/** The generator's tile: an open lane tile (odd x, even y) whose four diagonal neighbours are open floor too. */
const GEN = { x: 3, y: 8 };
/** On GEN's diagonal: a Junction Blast plus can never reach it, the City Rumble disc always does. */
const DIAGONAL = { x: 4, y: 7 };
/** Keeps the match alive after the first catch (Last Player Standing ends with one fighter left), far from the blast. */
const BYSTANDER = { x: 14, y: 0 };

export const RUMBLE_BLAST: Lesson = {
  id: 'rumble-blast',
  course: 'beginner',
  rules: 'rumble',
  readyAfter: true,
  title: 'City Rumble: round blasts',
  summary: 'The red area is a circle: diagonals burn too.',
  objective: 'Catch the dummy standing on the diagonal. A round blast reaches it; a plus never would.',
  facts: [
    'City Rumble, Free-for-All, Team Deathmatch and campaign missions use ROUND blasts: every tile about 2 tiles from the generator burns, diagonals included.',
    'Junction Blast and raids use the plus (up, down, left, right only). Check the badge on a lesson before you copy a habit.',
    'Concrete and crates cast a shadow: tiles hidden behind them are safe. Concrete is never hit.',
    'In City Rumble you start with two generators. Power comes from eliminations: each reward makes your circle or your generator count grow.',
  ],
  controls: ['move', 'place'],
  demo: {
    build: () =>
      demoBoard([2, 8], () => undefined, {
        settings: { game: 'survival' },
        others: [
          dummy([DIAGONAL.x, DIAGONAL.y], 'ON THE DIAGONAL', 'campusQueen'),
          dummy([BYSTANDER.x, BYSTANDER.y], 'DUMMY 2'),
        ],
      }),
    beats: [
      {
        caption: 'City Rumble blasts are ROUND. Here is a generator in open ground.',
        acts: { 0: [walk('right', 1), place] },
        hold: 80,
      },
      {
        // the wait for the blast is in THIS beat: the caption (and the red circle) stay up for the whole fuse
        caption: 'Everything inside the red circle burns, diagonals too. Get clear.',
        acts: { 0: [walk('left', 3), untilEvent('generatorExploded')] },
      },
      {
        caption: 'The dummy on the diagonal is caught. In Junction Blast a plus would have missed it.',
        acts: { 0: [wait(100)] },
      },
    ],
  },
  practice: {
    build: (c: CharacterId) =>
      practiceBoard(c, () => undefined, {
        settings: { game: 'survival' },
        others: [
          dummy([DIAGONAL.x, DIAGONAL.y], 'TARGET', rivalOf(c)),
          dummy([BYSTANDER.x, BYSTANDER.y], 'DUMMY 2', 'campusQueen'),
        ],
      }),
    tasks: [
      {
        id: 'catch',
        label: 'Catch the dummy on the diagonal',
        instruction:
          'Walk to the marker and press {A}. The red circle is the blast: the TARGET on the diagonal is inside it. Then run clear.',
        controls: ['move', 'place'],
        markers: markAt([GEN.x, GEN.y]),
        done: eliminatedBy('flame', (id) => id === 1),
        mistakes: [
          tip(
            'out-of-reach',
            'That spot will not reach the target. City Rumble blasts are round, about 2 tiles out in every direction: stand next to it, diagonals count.',
            (ctx) =>
              ctx.events.some((e) => {
                if (e.type !== 'generatorPlaced' || e.ownerId !== ctx.localId) return false;
                const g = ctx.state.generators.find((o) => o.id === e.generatorId);
                const t = ctx.state.players[1]!;
                return !!g && !previewBlast(ctx.state, g).has(t.y * ctx.state.width + t.x);
              }),
          ),
        ],
        praise: 'Caught on the diagonal! Round blasts burn diagonals, so a diagonal is never safe.',
      },
      {
        id: 'clear',
        label: 'Place one and get out of the circle',
        instruction:
          'Now on your own: place a generator, then leave the red area before it blows. A pillar between you and it also shelters you.',
        controls: ['move', 'place'],
        checkpoint: true,
        done: survivedOwnBlast(),
        praise: 'Well done! Out of the circle means still in the match. You are ready for a first match.',
      },
    ],
  },
};
