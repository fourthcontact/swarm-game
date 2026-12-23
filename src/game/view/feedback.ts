/**
 * Feedback for what just happened in the sim: rings, particles, sounds and
 * toasts for each fx event and death, and sparks where shots land. Client
 * only: none of it feeds back into the world. Split out of gameView.ts in #338.
 */
import { WHITE, mixRgb } from '../../content/factions';
import { MATCH_RGB, nameOf } from '../../render/palette';
import { BOON_RGB, FERAL, sceneHooks } from '../../render/scene';
import { BLOOM_GLOW, BLOOM_RGB } from '../../render/bloom';
import { BOONS, SIEGE, WAVE_KINDS, waveSize } from '../../sim/modes/siege';
import { DAMAGE_VS, TICK_HZ, NEST_NAMES, NEUTRAL } from '../../sim/index';
import type { World } from '../../sim/world';
import { possessive, teamName, verb } from '../../ui/hud/teams';
import type { BloomFx } from './bloom';
import type { Services } from './index';

/** A faction's color as CSS. */
export function hex(f: number): string {
  const c = MATCH_RGB[f] ?? MATCH_RGB[NEUTRAL];
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Any of `human`'s dots within `r` of a point. */
export function isNearMine(w: World, human: number, x: number, y: number, r: number): boolean {
  for (let i = 0; i < w.n; i++) {
    if (w.alive[i] && w.owner[i] === human && (w.x[i] - x) ** 2 + (w.y[i] - y) ** 2 < r * r) return true;
  }
  return false;
}

export class Feedback {
  /** the citadel's walls were breached (sounded once) */
  private breached = false;
  private bloomToasted = false;
  /** the tick of the last Bloom surge wave toasted (-1: none yet) */
  private surgeWave = -1;
  /** Scratch point for per-frame camera transforms (#379); read it before the next call. */
  private readonly pt = new Float64Array(2);

  constructor(private readonly s: Services) {}

  /** Sparks where counters land, glints where shots bounce off. Sampled, client-only. */
  sparks(w: World, paused: boolean): void {
    if (w.beamCount === 0 || paused) return;
    const { particles, camera } = this.s;
    for (let n = 0; n < 8; n++) {
      const k = Math.floor(Math.random() * w.beamCount);
      const a = w.beams[k * 2], t = w.beams[k * 2 + 1];
      if (a < 0) continue;
      const p = camera.toScreenInto(w.x[t], w.y[t], this.pt);
      const sx = p[0], sy = p[1];
      if (sx < 0 || sy < 0 || sx > camera.viewW || sy > camera.viewH) continue;
      const eff = DAMAGE_VS[w.kind[a]][w.kind[t]];
      if (eff >= 1.3 && Math.random() < 0.5) {
        particles.burst(w.x[t], w.y[t], mixRgb(MATCH_RGB[w.owner[a]], WHITE, 0.5), 2, 70, 1.6, 0.22);
      } else if (eff <= 0.75 && Math.random() < 0.2) {
        particles.burst(w.x[t], w.y[t], [170, 176, 196], 1, 50, 1.2, 0.15);
      }
    }
  }

  /** Play out the world's deaths and fx events for `human`, then empty them. */
  drain(w: World, human: number, warlord: number | undefined, bloom: BloomFx, now: number): void {
    const { particles, rings, sfx, camera, toast } = this.s;
    const d = w.deaths;
    for (let k = 0; k < d.length; k += 4) {
      // The Bloom's units burst into slow, drifting spores (#94).
      if (d[k + 3]) particles.burst(d[k], d[k + 1], BLOOM_GLOW, 4, 35, 2.2, 1.4, 1.2);
      else particles.burst(d[k], d[k + 1], MATCH_RGB[d[k + 2]], 4, 55, 2, 0.5);
      sfx.death(d[k], d[k + 1], d[k + 2]);
    }
    // Echoes (#443): motes, beams and the rise, from the room chunk
    if (w.echoes) sceneHooks.echoFeedback?.(w, human, now, this.s);
    w.deaths.length = 0;
    // A stronghold's walls breached: the first time you contest the citadel.
    if (!this.breached && w.citadel >= 0 && w.nests[w.citadel].contested && w.nests[w.citadel].owner !== human) {
      this.breached = true;
      sfx.citadelBreach();
      toast('At the citadel: take it to win', hex(warlord ?? w.nests[w.citadel].owner));
    }

    /** whose Blink has sounded this update: one cast sends an effect per knot of dots, biggest first */
    let blinked = -1;
    for (const e of w.fx) {
      const c = MATCH_RGB[e.f] ?? WHITE;
      const nest = w.nests[e.nest];
      switch (e.type) {
        case 'capture':
          if (e.nest === w.citadel && e.f === human) sfx.citadelFall();
          rings.add({ x: e.x, y: e.y, r0: e.r, r1: e.r * 3.2, dur: 0.7, c, thick: 2.5 });
          particles.burst(e.x, e.y, c, 26, 120, 2.6, 0.8);
          sfx.capture(e.x, e.y, e.f === human);
          if (e.f === human) toast(`Captured ${NEST_NAMES[nest.type]}`, hex(e.f));
          break;
        case 'neutralize':
          rings.add({ x: e.x, y: e.y, r0: e.r * 1.4, r1: e.r * 0.6, dur: 0.5, c: MATCH_RGB[e.prev] ?? WHITE, thick: 2 });
          // a resigner's nests all go at once (#291): no toast for each
          if (human >= 0 && e.prev === human && !w.factions[human].resigned) {
            sfx.lost(e.x, e.y);
            toast(`Lost ${NEST_NAMES[nest.type]}`, '#ff5d73');
          }
          break;
        case 'levelup':
          rings.add({ x: e.x, y: e.y, r0: e.r, r1: e.r * 2.2, dur: 0.6, c: WHITE, thick: 2 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.5, r1: e.r * 1.6, dur: 0.5, c, thick: 4 });
          sfx.levelUp(e.x, e.y, e.f === human);
          if (e.f === human) {
            toast(`${NEST_NAMES[nest.type]} upgraded to level ${nest.level}`, hex(e.f));
          }
          break;
        case 'retype':
          // Choose your start (#514): the start takes its new shape in a burst of its owner's colour.
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.6, r1: e.r * 2.4, dur: 0.55, c, thick: 3 });
          particles.burst(e.x, e.y, c, 18, 90, 2.2, 0.6);
          if (e.f === human) sfx.levelUp(e.x, e.y, true);
          break;
        case 'leveldown':
          // A captured nest loses a level (#460): a ring shrinks in, the reverse of a level-up.
          rings.add({ x: e.x, y: e.y, r0: e.r * 2.2, r1: e.r, dur: 0.6, c: WHITE, thick: 2 });
          break;
        case 'attune':
          // Attune (#461): the nest turns over in its owner's colour; the recovery ring then fills as usual.
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.2, r1: e.r * 1.1, dur: 0.45, c, thick: 0, disc: true });
          rings.add({ x: e.x, y: e.y, r0: e.r * 1.8, r1: e.r * 0.9, dur: 0.6, c, thick: 3 });
          particles.burst(e.x, e.y, c, 18, e.r * 1.4, 1.6, 0.8);
          sfx.levelUp(e.x, e.y, e.f === human);
          break;
        case 'nova': {
          rings.add({ x: e.x, y: e.y, r0: 6, r1: e.r, dur: 0.55, c: WHITE, thick: 5 });
          rings.add({ x: e.x, y: e.y, r0: 4, r1: e.r * 1.15, dur: 0.8, c, thick: 3 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.2, r1: e.r, dur: 0.35, c, thick: 0, disc: true });
          particles.burst(e.x, e.y, c, 60, e.r * 2.2, 2.8, 1.2);
          const [sx, sy] = camera.toScreen(e.x, e.y);
          if (sx > -200 && sy > -200 && sx < camera.viewW + 200 && sy < camera.viewH + 200) {
            camera.shake = Math.min(1, camera.shake + (e.f === human ? 0.9 : 0.5));
          }
          sfx.nova(e.x, e.y, e.f === human);
          break;
        }
        case 'swarmCall':
          rings.add({ x: e.x, y: e.y, r0: 4, r1: e.r, dur: 0.35, c, thick: 1.5 });
          break;
        case 'surge':
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.3, r1: e.r * 1.4, dur: 0.5, c, thick: 2 });
          sfx.surge(e.x, e.y, e.f === human);
          break;
        case 'fortify':
          rings.add({ x: e.x, y: e.y, r0: e.r * 1.3, r1: e.r * 0.8, dur: 0.45, c: WHITE, thick: 3 });
          sfx.fortify(e.x, e.y, e.f === human);
          break;
        case 'barrage':
          sfx.barrageCast(e.x, e.y);
          if (e.f !== human && isNearMine(w, human, e.x, e.y, e.r * 1.5)) toast('Incoming Barrage! Move out', '#ff5d73');
          break;
        case 'barrageHit': {
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.2, r1: e.r * 1.1, dur: 0.5, c: WHITE, thick: 4 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.5, r1: e.r, dur: 0.3, c, thick: 0, disc: true });
          particles.burst(e.x, e.y, c, 40, e.r * 2, 2.6, 1.5);
          const [sx, sy] = camera.toScreen(e.x, e.y);
          if (sx > -200 && sy > -200 && sx < camera.viewW + 200 && sy < camera.viewH + 200) {
            camera.shake = Math.min(1, camera.shake + (e.f === human ? 0.9 : 0.5));
          }
          sfx.barrageHit(e.x, e.y, e.f === human);
          break;
        }
        case 'blink': {
          // a stray dot or two gets a smaller puff than a full group
          const motes = Math.min(30, Math.round(e.r * 0.8));
          particles.burst(e.x0, e.y0, c, motes, 90, 2.2, 0.5);
          particles.burst(e.x, e.y, c, motes, 90, 2.2, 0.5);
          rings.add({ x: e.x0, y: e.y0, r0: e.r, r1: 4, dur: 0.3, c, thick: 2 });
          rings.add({ x: e.x, y: e.y, r0: 4, r1: e.r * 1.3, dur: 0.4, c, thick: 2 });
          if (blinked !== e.f) sfx.blink(e.x0, e.y0, e.x, e.y, e.f === human);
          blinked = e.f;
          break;
        }
        case 'lockdown':
          rings.add({ x: e.x, y: e.y, r0: e.r * 3, r1: e.r * 1.2, dur: 0.5, c: WHITE, thick: 3 });
          sfx.lockdown(e.x, e.y, e.f === human || e.prev === human);
          if (e.prev === human) toast(`Your ${NEST_NAMES[nest.type]} is locked down`, '#ff5d73');
          break;
        case 'upgradeFail':
          if (e.f === human) {
            sfx.fail();
            toast(`Need ${e.r} more dots near the nest to upgrade`, '#ffb627');
          }
          break;
        case 'eliminated':
          if (e.f === human) toast(w.factions[e.f].resigned ? 'You resigned' : 'You have been eliminated', '#ff5d73');
          else {
            toast(`${nameOf(e.f)} ${w.factions[e.f].resigned ? 'resigned' : 'eliminated'}`, hex(e.f));
            sfx.eliminated();
          }
          break;
        case 'absorb':
          break;
        case 'swarmSpawn':
          rings.add({ x: e.x, y: e.y, r0: e.r * 2.5, r1: e.r * 0.5, dur: 0.8, c: FERAL, thick: 3 });
          sfx.swarmHorn();
          toast('A wild swarm is coming! It hunts the biggest army', '#d65c4e');
          break;
        case 'bloomSwarm':
          rings.add({ x: e.x, y: e.y, r0: e.r * 2.5, r1: e.r * 0.5, dur: 0.9, c: FERAL, thick: 3 });
          bloom.swell(w, e.x, e.y, now);
          sfx.bloomSwarm();
          if (!this.bloomToasted) toast('The Bloom sends its swarms. They hunt every army alike', '#d65c4e');
          this.bloomToasted = true;
          break;
        case 'surgeWarn':
          sfx.escalation();
          camera.shake = Math.min(1, camera.shake + 0.4);
          toast(`The Bloom is coming for this field: it surges in ${e.r}s, and every wave grows`, '#d65c4e');
          break;
        case 'bloomSurge':
          rings.add({ x: e.x, y: e.y, r0: 40 + e.r * 3, r1: 20, dur: 1.1, c: FERAL, thick: 4 });
          sfx.swarmHorn();
          if (this.surgeWave !== w.tick) toast(this.surgeWave < 0 ? 'The Bloom surges! End this battle before it ends you' : `The Bloom surges again, ${e.r} strong`, '#d65c4e');
          this.surgeWave = w.tick;
          break;
        case 'heartWindup':
          rings.add({ x: e.x, y: e.y, r0: e.r * 1.6, r1: e.r, dur: 0.9, c: FERAL, thick: 2 });
          sfx.heartWindup(e.x, e.y);
          break;
        case 'siegeWave': {
          // e.prev: the wave's index in the schedule; e.x0: which side (a pincer fires one per side).
          const wave = w.siege?.waves[e.prev];
          rings.add({ x: e.x, y: e.y, r0: 20, r1: 140, dur: 0.9, c: FERAL, thick: 3 });
          if (wave && e.x0 === 0) {
            sfx.siegeWave();
            toast(`Wave ${e.prev + 1}: ${WAVE_KINDS[wave.kind].name}, ${waveSize(w, wave)} strong`, '#e3707a');
          }
          break;
        }
        case 'capitalLost':
          rings.add({ x: e.x, y: e.y, r0: e.r * 3, r1: e.r, dur: 0.6, c: [255, 93, 115], thick: 3 });
          // Co-op (#228): your own capital sounds the alarm; an ally's is a call for help.
          if (e.f === human || (w.siege?.defenders.length ?? 1) === 1) {
            sfx.capitalAlarm();
            toast(`Your capital has fallen: retake it within ${SIEGE.retake / TICK_HZ} seconds!`, '#ff5d73');
          } else toast(`${nameOf(e.f)}'s capital has fallen: help retake it!`, hex(e.f));
          break;
        case 'boonOffer':
          sfx.boonOffer();
          break;
        case 'boonTaken': {
          const id = (Object.keys(BOONS) as (keyof typeof BOONS)[])[e.prev];
          const own = e.f === human;
          if (id) toast(`${own ? '' : `${nameOf(e.f)}: `}${BOONS[id].name}: ${BOONS[id].text.toLowerCase()}`, hex(e.f));
          rings.add({ x: e.x, y: e.y, r0: e.r, r1: e.r * 3, dur: 0.6, c: MATCH_RGB[e.f], thick: 3 });
          sfx.levelUp(e.x, e.y, true);
          break;
        }
        case 'capitalRetaken':
          toast('Capital retaken', hex(e.f));
          break;
        case 'boonDrop': {
          // Co-op (#228): a boon drops outside a defender's walls; capture it to take it.
          const id = (Object.keys(BOONS) as (keyof typeof BOONS)[])[e.prev];
          rings.add({ x: e.x, y: e.y, r0: e.r * 3, r1: e.r, dur: 0.8, c: BOON_RGB, thick: 3 });
          if (id) toast(`A boon drops${e.f === human ? ' outside your walls' : ` near ${nameOf(e.f)}`}: ${BOONS[id].name}. Capture it!`, `rgb(${BOON_RGB.join(',')})`);
          sfx.boonOffer();
          break;
        }
        case 'heartPulse': {
          rings.add({ x: e.x, y: e.y, r0: 20, r1: e.r, dur: 0.4, c: FERAL, thick: 5 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.4, r1: e.r, dur: 0.35, c: FERAL, thick: 0, disc: true });
          const [sx, sy] = camera.toScreen(e.x, e.y);
          if (sx > -100 && sy > -100 && sx < camera.viewW + 100 && sy < camera.viewH + 100) camera.shake = Math.min(1, camera.shake + 0.3);
          sfx.heartPulse(e.x, e.y);
          break;
        }
        case 'heartPhase':
          rings.add({ x: e.x, y: e.y, r0: 20, r1: e.r * 2.2, dur: 1, c: WHITE, thick: 4 });
          particles.burst(e.x, e.y, FERAL, 60, 160, 3, 1);
          particles.burst(e.x, e.y, BLOOM_GLOW, 50, 90, 3, 2.4, 0.8);
          camera.shake = Math.min(1, camera.shake + 0.5);
          sfx.heartPhase();
          toast('The heart rages! Its swarms rally to defend it', '#d65c4e');
          break;
        case 'heartDown': {
          const kc = e.f >= 0 && e.f < NEUTRAL ? c : FERAL;
          rings.add({ x: e.x, y: e.y, r0: 10, r1: e.r * 3, dur: 1.4, c: WHITE, thick: 6 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.3, r1: e.r * 2, dur: 0.8, c: kc, thick: 0, disc: true });
          // It collapses into a cloud of spores that drifts and fades (#94).
          particles.burst(e.x, e.y, BLOOM_RGB, 70, 240, 3.4, 1.6);
          particles.burst(e.x, e.y, BLOOM_GLOW, 140, 130, 3.4, 3.4, 0.6);
          camera.shake = 1;
          sfx.heartDown(e.x, e.y, e.f === human);
          if (e.f === human) toast('You destroyed the heart of the Bloom!', hex(e.f));
          else if (e.f >= 0 && e.f < NEUTRAL) toast(`${nameOf(e.f)} destroyed the heart. Now beat them`, hex(e.f));
          break;
        }
        case 'dropIncoming':
          sfx.dropIncoming();
          toast('Supply drop incoming: hold it alone for energy and a free upgrade', '#ffe28c');
          break;
        case 'dropTaken':
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.4, r1: e.r * 2.4, dur: 0.7, c, thick: 3 });
          particles.burst(e.x, e.y, c, 30, 110, 2.4, 0.8);
          sfx.dropTaken(e.x, e.y, e.f === human);
          if (e.f === human) toast(e.nest >= 0 ? 'Supply drop: +energy and a free upgrade' : 'Supply drop: +energy', hex(e.f));
          else toast(`${nameOf(e.f)} took the supply drop`, hex(e.f));
          break;
        case 'colossusSpawn':
          rings.add({ x: e.x, y: e.y, r0: e.r * 3, r1: e.r * 0.5, dur: 1.2, c: FERAL, thick: 4 });
          sfx.colossus();
          toast('The Colossus wakes. Land the killing blow for full energy and a free upgrade', '#d65c4e');
          break;
        case 'stomp': {
          rings.add({ x: e.x, y: e.y, r0: 8, r1: e.r, dur: 0.35, c: FERAL, thick: 3 });
          const [sx, sy] = camera.toScreen(e.x, e.y);
          if (sx > -50 && sy > -50 && sx < camera.viewW + 50 && sy < camera.viewH + 50) camera.shake = Math.min(1, camera.shake + 0.15);
          sfx.stomp(e.x, e.y);
          break;
        }
        case 'colossusDown': {
          const kc = e.f >= 0 && e.f < NEUTRAL ? c : FERAL;
          rings.add({ x: e.x, y: e.y, r0: 10, r1: e.r * 2, dur: 0.9, c: WHITE, thick: 5 });
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.3, r1: e.r * 1.5, dur: 0.5, c: kc, thick: 0, disc: true });
          particles.burst(e.x, e.y, FERAL, 70, 180, 3, 1.1);
          camera.shake = Math.min(1, camera.shake + 0.6);
          sfx.colossusDown(e.x, e.y, e.f === human);
          if (e.f === human) toast('You felled the Colossus! Full energy and a free upgrade', hex(e.f));
          else if (e.f >= 0 && e.f < NEUTRAL) toast(`${nameOf(e.f)} felled the Colossus`, hex(e.f));
          break;
        }
        case 'domStart': {
          const mine = w.teamOf[e.f] === w.teamOf[human];
          sfx.domStart(mine);
          const keys = w.keys.length;
          // In a team match, name the team (#74).
          const who = teamName(w, human, e.f);
          const are = verb(who, 'is', 'are');
          if (mine) toast(keys ? `Halfway to a key-nest win! Keep scoring on the ${keys} key nests` : `${who.name} ${are} dominating! Hold ${w.domNeed(w.teamOf[e.f])} nests for 30s to win`, hex(e.f));
          else toast(keys ? `${who.name} ${are} halfway to a key-nest win! Take or contest their key nests` : `${who.name} ${are} dominating! Take back a nest to stop them`, '#ff5d73');
          for (const n of w.nests) {
            if (n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] === w.teamOf[e.f]) {
              rings.add({ x: n.x, y: n.y, r0: n.r, r1: n.r * 3, dur: 0.8, c: MATCH_RGB[n.owner], thick: 3 });
            }
          }
          break;
        }
        case 'domBreak': {
          const mine = w.teamOf[e.f] === w.teamOf[human];
          sfx.domBreak(mine);
          toast(`${possessive(teamName(w, human, e.f))} domination ${mine ? 'was' : 'is'} broken`, mine ? '#ff5d73' : '#9aa4c7');
          break;
        }
        case 'crystal':
          rings.add({ x: e.x, y: e.y, r0: e.r * 0.4, r1: e.r * 1.5, dur: 0.6, c, thick: 2 });
          particles.burst(e.x, e.y, c, 14, 70, 2, 0.6);
          sfx.crystal(e.x, e.y, e.f === human);
          break;
        case 'escalation':
          toast('Escalation: comeback bonuses are fading. Time to close it out!', '#ffb627');
          sfx.escalation();
          break;
      }
    }
    w.fx.length = 0;
  }
}
