import { NestType, POWER } from '../../../sim/constants';
import { nestIcon } from '../../../ui/common/nesticon';
import type { Mission } from '../types';
import { nest, wall, map, solo, versus } from '../maps';
import { unowned, won, orderedSince, nestSpot, headingAny, notMine, energyFor, armyEnergyFor, fortified, lockedLeft, onTheWay, same, waitTake, feedStatus, selectArmy, at, sendTo, SWARM_LEAD, swarmStatus } from '../helpers';

/** The tutorial missions: nest powers, then upgrades and Nova. */
export const POWERS = [
  {
    id: 'nestpowers',
    title: 'Nest powers',
    teaches: 'Every nest type but the Hive gives a power: Fortify, Barrage, Blink and Lockdown.',
    learned: [
      `A Forge ${nestIcon(NestType.Forge)} gives <b>Fortify</b>: your selected dots take half damage, but move slower.`,
      `A Spire ${nestIcon(NestType.Spire)} gives <b>Barrage</b>: a shell from your nearest nest, for guards near your land.`,
      `A Den ${nestIcon(NestType.Swift)} gives <b>Blink</b>: your selected dots jump toward the cursor, even over walls.`,
      `A Bastion ${nestIcon(NestType.Bastion)} gives <b>Lockdown</b>: an enemy nest stops spawning for a while.`,
      'Powers need the nest held: lose the nest, lose the power.',
    ],
    // Surge is known, but its energy is for the new powers here.
    locked: ['surge', 'nova', 'upgrade'],
    readPause: true,
    setup: () => ({
      // No domination win: holding four of six nests mustn't end the lesson early.
      domShare: 2,
      ...versus(
        map(
          [
            nest(120, 340, NestType.Hive, 0, 20),
            nest(300, 180, NestType.Forge, -1, 4),
            // Level 2: it shoots back, which is what Fortify is for.
            nest(300, 500, NestType.Spire, -1, 6, { level: 2 }),
            // Within Barrage reach of the Spire, and close enough to the wall that a Blink
            // from around it lands well inside the Bastion's pocket.
            nest(620, 360, NestType.Swift, -1, 10),
            // In a walled pocket, open to the north: Blink hops the west wall.
            nest(800, 360, NestType.Bastion, -1, 8),
            // Far from the pocket's mouth, so nobody knocks it out on the way.
            nest(1000, 580, NestType.Hive, 1, 6),
          ],
          { walls: [wall(700, 230, 700, 480), wall(900, 230, 900, 480), wall(700, 480, 900, 480)] },
        ),
        'turtler',
        60,
        // Only there to be locked down and taken: it never comes for you, and stays tiny.
        true,
        8,
      ),
    }),
    steps: [
      {
        text: {
          desktop: `Every nest type but the Hive gives a <b>power</b>. Start with the Forge ${nestIcon(NestType.Forge)}: capture it.`,
          mobile: `Every nest type but the Hive gives a <b>power</b>. Start with the Forge ${nestIcon(NestType.Forge)}: capture it.`,
        },
        done: (c) => c.w.nests[1].owner === c.human,
        highlight: unowned([1]),
        wait: waitTake(() => [1], 'capture the Forge'),
        demo: sendTo(() => [1]),
      },
      {
        text: {
          desktop: 'Your Forge unlocks <b>Fortify (R)</b>: your selected dots take half damage but move slower, for a few seconds. Select your dots and press it.',
          mobile: 'Your Forge unlocks <b>Fortify</b>: your selected dots take half damage but move slower, for a few seconds. Select your dots and tap it.',
        },
        done: (c) => fortified(c),
        pulse: '[data-a=fortify]',
        status: armyEnergyFor('Fortify', 'fortify'),
        demo: (c) => [...selectArmy(c), { t: 'button', a: 'fortify' }],
      },
      {
        text: {
          desktop: `Now the Spire ${nestIcon(NestType.Spire)}. It’s level 2, so it shoots back: Fortify your dots before they go in.`,
          mobile: `Now the Spire ${nestIcon(NestType.Spire)}. It’s level 2, so it shoots back: Fortify your dots before they go in.`,
        },
        done: (c) => c.w.nests[2].owner === c.human,
        highlight: unowned([2]),
        wait: waitTake(() => [2], 'capture the Spire'),
        demo: sendTo(() => [2]),
      },
      {
        text: {
          desktop: `Your Spire unlocks <b>Barrage (F)</b>: a shell launched from your nearest nest. Press it, then click the guards of the Den ${nestIcon(NestType.Swift)}.`,
          mobile: `Your Spire unlocks <b>Barrage</b>: a shell launched from your nearest nest. Tap it, then tap the guards of the Den ${nestIcon(NestType.Swift)}.`,
        },
        // Done once the shell has landed, so the next lesson doesn't freeze it mid-air (#115).
        done: (c) => orderedSince(c, 'barrage') && !c.w.barrages.some((b) => b.owner === c.human),
        wait: {
          text: same('⏳ Shell in the air: watch it land on the guards.'),
          when: (c) => c.w.barrages.some((b) => b.owner === c.human),
        },
        highlight: () => [3],
        pulse: '[data-a=barrage]',
        status: energyFor('Barrage', POWER.barrageCost),
        demo: (c) => [{ t: 'button', a: 'barrage' }, { t: 'tap', at: at(c, 3) }],
      },
      {
        text: {
          desktop: `Fewer guards now: capture the Den ${nestIcon(NestType.Swift)}.`,
          mobile: `Fewer guards now: capture the Den ${nestIcon(NestType.Swift)}.`,
        },
        done: (c) => c.w.nests[3].owner === c.human,
        highlight: unowned([3]),
        wait: waitTake(() => [3], 'capture the Den'),
        demo: sendTo(() => [3]),
      },
      {
        text: {
          desktop: `Your Den unlocks <b>Blink (G)</b>: your dots jump toward the cursor, even over walls. Select them, press it, and click inside the walls around the Bastion ${nestIcon(NestType.Bastion)}.`,
          mobile: `Your Den unlocks <b>Blink</b>: your dots jump toward where you tap, even over walls. Select them, tap it, then tap inside the walls around the Bastion ${nestIcon(NestType.Bastion)}.`,
        },
        done: (c) => orderedSince(c, 'blink'),
        highlight: () => [4],
        pulse: '[data-a=blink]',
        status: armyEnergyFor('Blink', 'blink'),
        demo: (c) => [...selectArmy(c), { t: 'button', a: 'blink' }, { t: 'tap', at: at(c, 4) }],
      },
      {
        text: {
          desktop: `You’re over the wall: capture the Bastion ${nestIcon(NestType.Bastion)}.`,
          mobile: `You’re over the wall: capture the Bastion ${nestIcon(NestType.Bastion)}.`,
        },
        done: (c) => c.w.nests[4].owner === c.human,
        highlight: unowned([4]),
        wait: waitTake(() => [4], 'capture the Bastion'),
        demo: sendTo(() => [4]),
      },
      {
        text: {
          desktop: 'Your Bastion unlocks <b>Lockdown (T)</b>: an enemy nest stops making dots for a while. Press it, then click the enemy’s home.',
          mobile: 'Your Bastion unlocks <b>Lockdown</b>: an enemy nest stops making dots for a while. Tap it, then tap the enemy’s home.',
        },
        // A quick army can take the home before there's energy to lock it (#481): then there's nothing left to lock.
        done: (c) => lockedLeft(c, 5) > 0 || c.w.nests[5].owner === c.human,
        highlight: () => [5],
        pulse: '[data-a=lockdown]',
        status: energyFor('Lockdown', POWER.lockdownCost),
        demo: (c) => [{ t: 'button', a: 'lockdown' }, { t: 'tap', at: at(c, 5) }],
      },
      {
        text: {
          desktop: 'Its home can’t make dots now: take it, and finish its last dots.',
          mobile: 'Its home can’t make dots now: take it, and finish its last dots.',
        },
        done: won,
        highlight: (c) => notMine(c, [5]),
        status: (c) => (lockedLeft(c, 5) > 0 ? `Locked down: <b>${Math.ceil(lockedLeft(c, 5))}s</b> left` : null),
        wait: {
          text: onTheWay('knock the enemy out'),
          when: (c) => headingAny(c, notMine(c, [5]).map((id) => nestSpot(c, id))),
        },
        demo: sendTo((c) => notMine(c, [5])),
      },
    ],
  },
  {
    id: 'powers',
    title: 'Grow stronger',
    teaches: 'Level up nests, and use Nova.',
    learned: ['Feeding dots into a nest levels it up: faster spawns and a turret.', 'Nova blasts everything around the selected dots: save it for big fights.'],
    locked: ['fortify', 'barrage', 'blink', 'lockdown'],
    readPause: true,
    setup: () =>
      solo(
        map(
          [
            nest(200, 340, NestType.Hive, 0, 30),
            nest(690, 330, NestType.Bastion, -1, 10),
            nest(600, 560, NestType.Hive, -1, 6),
          ],
          {
            fields: [{ kind: 'nebula', x1: 560, y1: 120, x2: 640, y2: 200, r: 60 }],
            // Swarms come when the Nova step summons them (then every 35 s), big
            // enough to outlast the home turret for a few seconds.
            events: { params: { swarm: { first: 100000, every: 35, size: 32 }, drop: null, colossus: [], regrow: 0 }, swarmSpawns: [[780, 40]], dropSpots: [[420, 340], [560, 420]], colossusPaths: [] },
          },
        ),
        100,
      ),
    steps: [
      {
        text: {
          desktop: 'A nest levels up by <b>feeding it dots</b>: enough of your dots must stand next to it. Select your home nest and press <b>Upgrade (U)</b>. Level 2 spawns faster and shoots back.',
          mobile: 'A nest levels up by <b>feeding it dots</b>: enough of your dots must stand next to it. Tap your home nest, then tap <b>Upgrade</b>. Level 2 spawns faster and shoots back.',
        },
        done: (c) => c.w.nests.some((n) => n.owner === c.human && n.level >= 2),
        highlight: () => [0],
        status: (c) => feedStatus(c, 0),
        wait: {
          text: { desktop: '⏳ Your dots are feeding the nest: it levels up when they’re all in.', mobile: '⏳ Your dots are feeding the nest: it levels up when they’re all in.' },
          when: (c) => orderedSince(c, 'upgrade') && c.w.nests[0].feedIncoming > 0,
        },
        demo: (c) => [{ t: 'tap', at: at(c, 0) }, { t: 'button', a: 'upgrade' }],
      },
      {
        text: {
          desktop: 'A wild swarm is on its way. Gather your army at home, and when the swarm arrives select them and press <b>Nova (E)</b>.',
          mobile: 'A wild swarm is on its way. Gather your army at home, and when the swarm arrives select them and tap <b>Nova</b>.',
        },
        done: (c) => orderedSince(c, 'nova'),
        highlight: () => [0],
        status: swarmStatus,
        enter: (c) => [{ t: 'summon', p: c.human, secs: SWARM_LEAD }],
        demo: (c) => [...selectArmy(c), { t: 'button', a: 'nova' }],
      },
      {
        text: {
          desktop: `Finish the job: capture the Bastion ${nestIcon(NestType.Bastion)}. Bastions shoot back hard, so go in big.`,
          mobile: `Finish the job: capture the Bastion ${nestIcon(NestType.Bastion)}. Bastions shoot back hard, so go in big.`,
        },
        done: (c) => c.w.nests[1].owner === c.human,
        highlight: unowned([1]),
        wait: waitTake(() => [1], 'capture the Bastion'),
        demo: sendTo(() => [1]),
      },
    ],
  },
] satisfies Mission[];
