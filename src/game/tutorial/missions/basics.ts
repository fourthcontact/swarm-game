import { surgeCost } from '../../../sim/commands';
import { inArmy } from '../../../sim/world';
import { NEUTRAL, NestType, POWER } from '../../../sim/constants';
import { nestIcon } from '../../../ui/common/nesticon';
import type { Mission, StepCtx } from '../types';
import { nest, wall, map, solo, versus } from '../maps';
import { ALL_POWERS, owned, unowned, won, orderedSince, nestSpot, headingAny, notMine, energyFor, onTheWay, waitTake, selectArmy, at, sendTo } from '../helpers';

/** The tutorial missions: moving and capturing, rally points and nest types, a first fight. */
/** The player's dots a Surge can reach (#469). */
function armyDots(c: StepCtx): number {
  let n = 0;
  for (let i = 0; i < c.w.n; i++) if (c.w.owner[i] === c.human && inArmy(c.w, i)) n++;
  return n;
}

export const BASICS = [
  {
    id: 'move',
    title: 'First steps',
    teaches: 'Select your dots, send them, and capture nests.',
    learned: ['Select dots, then give them an order.', 'Move as one group: gather your dots, then send them together.', 'Nests you capture make more dots.'],
    locked: ALL_POWERS,
    brisk: true,
    setup: () => solo(map([nest(170, 340, NestType.Hive, 0, 12), nest(480, 300, NestType.Hive, -1, 3), nest(820, 400, NestType.Hive, -1, 6)])),
    steps: [
      {
        text: {
          desktop: 'Drag a box around your dots to select them, then <b>right-click</b> the glowing nest to send them.',
          mobile: 'Drag across your dots to select them, then <b>tap</b> the glowing nest to send them.',
        },
        done: (c) => owned(c) >= 2,
        highlight: unowned([1]),
        wait: waitTake(() => [1], 'capture the glowing nest'),
        demo: sendTo(() => [1]),
      },
      {
        text: {
          desktop: 'Captured nests make dots for you. The last nest has more guards: <b>select all your dots and send them together</b>, as one group. <small>WASD or middle-drag moves the map, the wheel zooms.</small>',
          mobile: 'Captured nests make dots for you. The last nest has more guards: <b>select all your dots and send them together</b>, as one group. <small>Two fingers move and zoom the map.</small>',
        },
        done: (c) => owned(c) >= 3,
        highlight: unowned([2]),
        wait: waitTake(() => [2], 'capture it'),
        demo: sendTo(() => [2]),
      },
    ],
  },
  {
    id: 'rally',
    title: 'Rally and nest types',
    teaches: 'Send new dots where they are needed, and meet the three unit types.',
    learned: [
      'A nest’s rally point sends its new dots straight to the front.',
      `${nestIcon(NestType.Hive)} Hives make Swarmers, ${nestIcon(NestType.Forge)} Forges make Shields, ${nestIcon(NestType.Spire)} Spires make Spears.`,
      'Swarmers beat Spears, Spears beat Shields, Shields beat Swarmers.',
    ],
    locked: ALL_POWERS,
    brisk: true,
    setup: () =>
      solo(
        map(
          [nest(160, 340, NestType.Hive, 0, 12), nest(470, 180, NestType.Forge, -1, 7), nest(560, 500, NestType.Hive, -1, 5), nest(900, 340, NestType.Spire, -1, 10)],
          { walls: [wall(700, 140, 700, 280), wall(700, 400, 700, 540)] },
        ),
      ),
    steps: [
      {
        text: {
          desktop: `<b>Click your nest</b> to select it, then right-click the glowing Forge ${nestIcon(NestType.Forge)}. That sets a rally point: new dots walk there by themselves.`,
          mobile: `<b>Drag across your nest</b> (dots and all) to select it, then tap the glowing Forge ${nestIcon(NestType.Forge)}. That sets a rally point: new dots walk there by themselves.`,
        },
        done: (c) => orderedSince(c, 'rally'),
        highlight: () => [1],
        demo: (c) => [{ t: 'tap', at: at(c, 0) }, { t: 'tap', at: at(c, 1), order: true }],
      },
      {
        text: {
          desktop: `Forges ${nestIcon(NestType.Forge)} make <b>Shields</b>: slow and tough. Capture the Forge and the Hive ${nestIcon(NestType.Hive)} below it.`,
          mobile: `Forges ${nestIcon(NestType.Forge)} make <b>Shields</b>: slow and tough. Capture the Forge and the Hive ${nestIcon(NestType.Hive)} below it.`,
        },
        done: (c) => c.w.nests[1].owner === c.human && c.w.nests[2].owner === c.human,
        highlight: unowned([1, 2]),
        wait: waitTake(() => [1, 2], 'hold the Forge and the Hive'),
        demo: sendTo(() => [1, 2]),
      },
      // Rock, paper, scissors (#115): the wheel comes to the middle, then goes home to its corner.
      {
        text: {
          desktop: 'Every type beats one and loses to another: <b>Swarmers overrun Spears, Spears pierce Shields, Shields stop Swarmers</b>. This wheel shows it. It lives in the corner, and lights up for the dots you select or the enemy you point at.',
          mobile: 'Every type beats one and loses to another: <b>Swarmers overrun Spears, Spears pierce Shields, Shields stop Swarmers</b>. This wheel shows it. It lives in the corner, and lights up for the dots you select.',
        },
        next: true,
        spotlight: '.counters',
        done: () => false,
      },
      {
        text: {
          desktop: `Spires ${nestIcon(NestType.Spire)} make <b>Spears</b>. Walls block the way: go through the gap and take the Spire.`,
          mobile: `Spires ${nestIcon(NestType.Spire)} make <b>Spears</b>. Walls block the way: go through the gap and take the Spire.`,
        },
        pulse: '.counters',
        done: (c) => c.w.nests[3].owner === c.human,
        highlight: unowned([3]),
        wait: waitTake(() => [3], 'capture the Spire'),
        demo: sendTo(() => [3]),
      },
    ],
  },
  {
    id: 'fight',
    title: 'First fight',
    teaches: 'Fight an enemy, use energy for Surge, and knock a player out.',
    learned: [
      'Fights start on their own when armies meet: bring more dots.',
      'Energy builds over time and from captures; powers spend it. Surge gives your selected dots a burst of speed and damage.',
      `Holding a nest type unlocks a power: a Spire ${nestIcon(NestType.Spire)} gives Barrage.`,
      'A player with no nests and no dots is out.',
    ],
    locked: ['nova', 'upgrade', 'fortify', 'barrage', 'blink', 'lockdown'],
    brisk: true,
    setup: () =>
      versus(
        map(
          [
            nest(150, 340, NestType.Hive, 0, 14),
            nest(950, 340, NestType.Hive, 1, 6),
            nest(420, 170, NestType.Hive, -1, 4),
            nest(420, 510, NestType.Forge, -1, 5),
            nest(700, 340, NestType.Hive, -1, 6),
          ],
          { walls: [wall(560, 60, 560, 250), wall(560, 430, 560, 620)] },
        ),
        'turtler',
        30,
        // A lesson, not a race: it defends but never comes for your nests,
        // and stays small however long you take.
        true,
        14,
      ),
    steps: [
      {
        text: {
          desktop: 'An enemy (pink) lives on the right. Grow first: capture the two glowing nests.',
          mobile: 'An enemy (pink) lives on the right. Grow first: capture the two glowing nests.',
        },
        done: (c) => c.w.nests[2].owner === c.human && c.w.nests[3].owner === c.human,
        highlight: unowned([2, 3]),
        wait: waitTake(() => [2, 3], 'hold both nests'),
        demo: sendTo(() => [2, 3]),
      },
      // A short tour of the screen before the first power (#115).
      {
        text: {
          desktop: 'Before the fight, a quick look around. This bar is your <b>energy</b>. It builds up over time, and faster with every nest you capture.',
          mobile: 'Before the fight, a quick look around. This bar is your <b>energy</b>. It builds up over time, and faster with every nest you capture.',
        },
        next: true,
        spotlight: '.hud-bottom',
        pulse: '.energy',
        done: () => false,
      },
      {
        text: {
          desktop: `<b>Powers</b> spend energy. Surge is always here; others unlock as you hold nest types. A Spire ${nestIcon(NestType.Spire)}, say, gives Barrage: you’ll try it next mission.`,
          mobile: `<b>Powers</b> spend energy. Surge is always here; others unlock as you hold nest types. A Spire ${nestIcon(NestType.Spire)}, say, gives Barrage: you’ll try it next mission.`,
        },
        next: true,
        spotlight: '.hud-bottom',
        pulse: '.actions',
        done: () => false,
      },
      {
        text: {
          desktop: 'Powers act on the dots you have <b>selected</b>: drag over them, or press <b>All (Z)</b> to take every one. Select first, then cast.',
          mobile: 'Powers act on the dots you have <b>selected</b>: drag over them, or tap <b>All</b> to take every one. Select first, then cast.',
        },
        next: true,
        spotlight: '.hud-bottom',
        pulse: '[data-a=all]',
        done: () => false,
      },
      {
        text: {
          desktop: `Fights happen by themselves when armies meet. When yours does, select your dots and press <b>Surge (Q)</b>. It <b>spends ${POWER.surgeCost}${POWER.surgePerDot ? '+' : ''} energy</b>: your dots run faster and hit harder for a while. Watch the energy bar drop.`,
          mobile: `Fights happen by themselves when armies meet. When yours does, select your dots and tap <b>Surge</b>. It <b>spends ${POWER.surgeCost}${POWER.surgePerDot ? '+' : ''} energy</b>: your dots run faster and hit harder for a while. Watch the energy bar drop.`,
        },
        done: (c) => orderedSince(c, 'surge'),
        highlight: unowned([4]),
        pulse: '.energy',
        // The price of surging the whole army, as the demo does (#469).
        status: (c) => energyFor('Surge', surgeCost(c.w, c.human, armyDots(c)))(c),
        demo: (c) => [...selectArmy(c), { t: 'button', a: 'surge' }],
      },
      {
        text: {
          desktop: 'Capture the enemy’s home nest and finish its dots to knock it out.',
          mobile: 'Capture the enemy’s home nest and finish its dots to knock it out.',
        },
        done: won,
        highlight: (c) => c.w.nests.filter((n) => n.owner !== c.human && n.owner >= 0 && n.owner !== NEUTRAL).map((n) => n.id),
        // Any push counts, through the middle nest too: the enemy is out once its home and dots are gone.
        wait: {
          text: onTheWay('knock the enemy out: its home nest and every last dot'),
          when: (c) => headingAny(c, notMine(c, c.w.nests.map((n) => n.id)).map((id) => nestSpot(c, id))),
        },
        demo: sendTo((c) => c.w.nests.filter((n) => n.owner !== c.human && n.owner >= 0 && n.owner !== NEUTRAL).map((n) => n.id)),
      },
    ],
  },
] satisfies Mission[];
