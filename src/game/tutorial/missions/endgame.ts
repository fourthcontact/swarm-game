import { NestType, TICK_HZ } from '../../../sim/constants';
import { quickSetup } from '../../matchSetup';
import type { Mission } from '../types';
import { nest, wall, map, versus } from '../maps';
import { owned, won, nestSpot, headingAny, toTake, same, selectArmy, at, sendTo } from '../helpers';

/** The tutorial missions: domination, then the graduation 1v1. */
export const ENDGAME = [
  {
    id: 'domination',
    title: 'Domination',
    teaches: 'Terrain, crystals, and winning by holding most of the map.',
    learned: ['Walls block movement and fire; nebula slows everything inside it.', 'Dots standing on a crystal charge your energy.', 'Hold the marked share of nests for 30 seconds to win by domination.'],
    locked: ['fortify', 'blink', 'lockdown'],
    readPause: true,
    // 5 of 9 nests: room to lose one to a raid and keep the countdown going.
    setup: () => ({
      domShare: 0.55,
      ...versus(
        map(
          [
            nest(140, 340, NestType.Hive, 0, 14),
            // A dug-in enemy home, so holding the map wins before a knockout does.
            nest(960, 340, NestType.Hive, 1, 22, { level: 2 }),
            nest(330, 140, NestType.Forge, -1, 5),
            nest(330, 540, NestType.Spire, -1, 5),
            nest(550, 340, NestType.Hive, -1, 9, { level: 2 }),
            nest(770, 140, NestType.Spire, -1, 5),
            nest(770, 540, NestType.Forge, -1, 5),
            nest(550, 110, NestType.Hive, -1, 4),
            nest(550, 570, NestType.Hive, -1, 4),
          ],
          {
            walls: [wall(440, 230, 440, 290), wall(440, 390, 440, 450), wall(660, 230, 660, 290), wall(660, 390, 660, 450)],
            fields: [{ kind: 'nebula', x1: 230, y1: 340, x2: 260, y2: 340, r: 50 }],
            crystals: [{ x: 300, y: 340, r: 34 }],
          },
        ),
        'turtler',
        0,
        false,
        // Not a full match yet (#115): it still raids, but builds at 40% speed and keeps a small army.
        18,
        0.4,
      ),
    }),
    steps: [
      {
        text: {
          desktop: 'Crystals charge energy while your dots stand on them. Park a few dots on the glowing crystal near home.',
          mobile: 'Crystals charge energy while your dots stand on them. Park a few dots on the glowing crystal near home.',
        },
        done: (c) => c.w.crystals.some((k) => k.holder === c.human),
        wait: {
          text: { desktop: '⏳ Dots heading to the crystal: it starts charging when they stand on it.', mobile: '⏳ Dots heading to the crystal: it starts charging when they stand on it.' },
          when: (c) => headingAny(c, [{ x: c.w.crystals[0].x, y: c.w.crystals[0].y, r: c.w.crystals[0].r * 1.5 }]),
        },
        demo: (c) => [...selectArmy(c, 80), { t: 'tap', at: [c.w.crystals[0].x, c.w.crystals[0].y], order: true }],
      },
      {
        text: {
          desktop: 'Take the glowing nests. The top bar shows nests held: <b>stay past its marker for 30 seconds</b> to win by domination. No need to storm the enemy’s home.',
          mobile: 'Take the glowing nests. The top bar shows nests held: <b>stay past its marker for 30 seconds</b> to win by domination. No need to storm the enemy’s home.',
        },
        // Won, or past the marker: the countdown runs, and the next step is holding on.
        done: (c) => won(c) || c.w.domTicks[c.w.teamOf[c.human]] > 0,
        // The nests to take; once they're held, home: hold on rather than attack.
        highlight: (c) => {
          const left = toTake(c);
          return left.length ? left : [0];
        },
        // Dots on the move, or every glowing nest held: now it's a matter of holding on.
        wait: {
          when: (c) => !toTake(c).length || headingAny(c, toTake(c).map((id) => nestSpot(c, id))),
          text: (c) =>
            same(
              toTake(c).length
                ? '⏳ Good, dots on their way. Keep taking the glowing nests until the top bar passes its marker.'
                : '⏳ Hold on: stay past the top bar’s marker for 30 seconds to win. Send dots to any nest the enemy raids.',
            ),
        },
        demo: sendTo(toTake),
      },
      // Alerts (#523): the bot raids while you hold, and a red marker shows where.
      {
        text: {
          desktop: 'Now hold for 30 seconds. The enemy will raid: a <b>red marker</b> shows where. Press <b>B</b> to look.',
          mobile: 'Now hold for 30 seconds. The enemy will raid: a <b>red marker</b> shows where. <b>Tap it</b> to look.',
        },
        done: won,
        highlight: (c) => (toTake(c).length ? toTake(c) : []),
        // Once you've looked, it's a matter of holding on.
        wait: {
          when: (c) => (c.looks ?? 0) > 0,
          text: same('⏳ Hold on past the top bar’s marker for 30 seconds. Send dots to any nest the enemy raids.'),
        },
        demo: sendTo(toTake),
      },
    ],
  },
  // The graduation match (#147): a real 1v1, tracked like the rest.
  {
    id: 'final',
    title: 'First real match',
    teaches: 'A full 1v1 against a Normal bot: everything you’ve learned, nothing held back.',
    learned: ['You beat a Normal bot.', 'From here: harder bots, bigger maps, free-for-alls and the campaign.'],
    locked: [],
    real: true,
    // A fresh random small map in your colour each time, like any quick 1v1.
    setup: () => quickSetup('normal1v1'),
    steps: [
      {
        text: {
          desktop: 'This one’s real: a <b>Normal bot</b> that grows, attacks and uses powers, and every power is yours too. Grow first: take the nests near you.',
          mobile: 'This one’s real: a <b>Normal bot</b> that grows, attacks and uses powers, and every power is yours too. Grow first: take the nests near you.',
        },
        done: (c) => owned(c) >= 3 || c.w.tick >= 60 * TICK_HZ,
      },
      {
        text: {
          desktop: 'Win: knock the bot out, or hold the marked share of nests for 30 seconds. Good luck!',
          mobile: 'Win: knock the bot out, or hold the marked share of nests for 30 seconds. Good luck!',
        },
        done: won,
      },
    ],
  },
] satisfies Mission[];
