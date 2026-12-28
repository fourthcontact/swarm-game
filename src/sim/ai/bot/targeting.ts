// Picking and launching an attack (#344): how the rivals stand, then every
// nest scored by value / defense / distance, and the best one we can afford
// attacked, staged outside a mouth where that pays.
import { Kind, NEUTRAL, NestType } from '../../constants';
import { dropsOnTake, supplyCap } from '../../nests';
import { queryRadius } from '../../spatial';
import { orderX, orderY, type Nest, type World } from '../../world';
import { CHOKE_BOT, CITADEL_BOT, CROWD, DOM_BOT, KEY_BOT, LEVEL_BOT, OPENING, RUNAWAY, SUPPLY_BOT } from './config';
import { scratch, type ThinkCtx } from './context';
import { keyPush } from './domination';
import { dangerWeigh, flagValue } from './flags';
import { isPlayer, playerMask, playersOpen, recallFromPlayers } from './gentle';
import type { Bot } from './index';
import { supportAttack } from './powers';
import { stageFor, stageTicks } from './staging';
import { warpFor } from './warp';
import { wallsBot, escalationOf, moveOf, paceOf } from '../../playtest';

let bucketHead = new Int32Array(0), bucketNext = new Int32Array(0);

/**
 * Per faction, how many dots of factions not on `myTeam` are ordered onto
 * its nests (within `CROWD.near` of one), each dot counted for the first
 * such nest in `w.nests` order. Nests sit in a coarse grid so each dot checks
 * only those nearby, not all of them (#315).
 */
export function crowdPressure(w: World, myTeam: number): Float64Array {
  const pressure = new Float64Array(NEUTRAL + 1);
  const nests = w.nests;
  if (!nests.length) return pressure;
  // A cell is wider than any nest's reach, with a margin for rounding, so a dot's match is in its 3×3 block.
  let cell = 1;
  for (const n of nests) cell = Math.max(cell, n.r + CROWD.near + 1);
  const cols = Math.max(1, Math.ceil(w.width / cell)), rows = Math.max(1, Math.ceil(w.height / cell));
  const cx = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor(x / cell)));
  const cy = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor(y / cell)));
  // Buckets as linked lists in reused typed arrays: no allocation per think. Rebuilt in full each call.
  if (bucketHead.length < cols * rows) bucketHead = new Int32Array(cols * rows);
  if (bucketNext.length < nests.length) bucketNext = new Int32Array(nests.length);
  const head = bucketHead, next = bucketNext;
  head.fill(-1, 0, cols * rows);
  for (let k = 0; k < nests.length; k++) {
    const n = nests[k];
    if (n.owner < 0 || n.owner === NEUTRAL) continue;
    const c = cy(n.y) * cols + cx(n.x);
    next[k] = head[c];
    head[c] = k;
  }
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i]) continue;
    const o = w.owner[i];
    if (o === NEUTRAL || w.teamOf[o] === myTeam) continue;
    const ox = orderX(w, i), oy = orderY(w, i);
    const x0 = cx(ox), y0 = cy(oy);
    let first = -1;
    for (let y = Math.max(0, y0 - 1); y <= Math.min(rows - 1, y0 + 1); y++) {
      for (let x = Math.max(0, x0 - 1); x <= Math.min(cols - 1, x0 + 1); x++) {
        for (let k = head[y * cols + x]; k >= 0; k = next[k]) {
          if (first >= 0 && k > first) continue;
          const n = nests[k];
          if (n.owner === o || w.teamOf[n.owner] === w.teamOf[o]) continue;
          if ((ox - n.x) ** 2 + (oy - n.y) ** 2 <= (n.r + CROWD.near) ** 2) first = k;
        }
      }
    }
    if (first >= 0) pressure[nests[first].owner]++;
  }
  return pressure;
}

/**
 * 2) Pick a target: value / (defense) / distance, and attack it if we can
 * afford to. Sets the context's home, opening, reserve and guard.
 */
export function attack(b: Bot, w: World, t: ThinkCtx): void {
  const { me, myTeam, idle, total, hostile, mine, mouths, used, take, send, cit, threatened } = t;
  let hx = 0, hy = 0;
  if (mine.length > 0) {
    for (const n of mine) {
      hx += n.x;
      hy += n.y;
    }
    hx /= mine.length;
    hy /= mine.length;
  } else if (idle.length > 0) {
    for (const s of idle) {
      hx += w.x[s];
      hy += w.y[s];
    }
    hx /= idle.length;
    hy /= idle.length;
  }
  t.hx = hx;
  t.hy = hy;

  let weakest = -1;
  for (let f = 0; f < NEUTRAL; f++) {
    const o = w.factions[f];
    if (!o.active || o.eliminated || w.teamOf[f] === myTeam) continue;
    if (weakest < 0 || w.unitCount[f] < w.unitCount[weakest]) weakest = f;
  }

  // Gang up on a runaway leader (human or bot) so FFAs don't just snowball.
  // Only after the opening, and scaled by how big the lead really is, so a
  // small early edge doesn't pull the whole map onto one player.
  let leader = -1, totalUnits = 0, rivals = 0;
  for (let f = 0; f < NEUTRAL; f++) {
    const o = w.factions[f];
    if (!o.active || o.eliminated) continue;
    totalUnits += w.unitCount[f];
    rivals++;
    if (w.teamOf[f] !== myTeam && (leader < 0 || w.unitCount[f] > w.unitCount[leader])) leader = f;
  }
  let leaderBonus = 1;
  if (leader >= 0 && rivals > 2 && w.tick > RUNAWAY.afterTicks && w.unitCount[leader] >= RUNAWAY.minUnits) {
    const share = w.unitCount[leader] / Math.max(1, totalUnits);
    const vsMe = w.unitCount[leader] / Math.max(1, w.unitCount[me]);
    const k = Math.min((share - RUNAWAY.share) / 0.25, (vsMe - RUNAWAY.vsMe) / 1.5, 1);
    // Late game: stop propping up the pack so someone can close it out.
    if (k > 0) leaderBonus = 1 + 0.9 * k * (1 - escalationOf(w));
  }

  // Finish off stragglers: a rival down to one nest and a tiny army is a
  // cheap kill, and leaving it alive just stalls the match.
  const myUnits = w.unitCount[me];
  const nestCount = new Int32Array(NEUTRAL + 1);
  for (const n of w.nests) if (n.owner >= 0 && n.owner < NEUTRAL) nestCount[n.owner]++;
  // Escalation widens what counts as a straggler, so endgames consolidate.
  const L = escalationOf(w);
  const straggler = (f: number) =>
    nestCount[f] <= 1 + 2 * L && myUnits >= 30 && w.unitCount[f] < myUnits * (0.3 + 0.3 * L);

  // Is a third party (not us, not the owner) standing on this nest?
  const hostileNotOwner = (n: Nest): boolean => {
    queryRadius(w, n.x, n.y, n.r, scratch);
    for (const s of scratch) {
      const o = w.owner[s];
      if (o !== n.owner && w.teamOf[o] !== myTeam && o !== NEUTRAL) return true;
    }
    return false;
  };

  // Who else is already attacking each rival: other factions' dots ordered onto its nests.
  const pressure = rivals > 2 ? crowdPressure(w, myTeam) : new Float64Array(NEUTRAL + 1);

  // How far each rival's capital is from ours (walking), and the nearest.
  const homeDist = new Float64Array(NEUTRAL + 1);
  let nearestRival = Infinity;
  if (rivals > 2 && w.tick < RUNAWAY.afterTicks) {
    const cap = w.nests.find((n) => n.capital && n.owner === me) ?? mine[0];
    for (const n of w.nests) {
      if (!cap || !n.capital || n.owner < 0 || n.owner === NEUTRAL || w.teamOf[n.owner] === myTeam) continue;
      homeDist[n.owner] = w.terrain.pathDist(cap.x, cap.y, n.x, n.y, w.tick);
      nearestRival = Math.min(nearestRival, homeDist[n.owner]);
    }
  }

  const pace = paceOf(w);
  // Opening: everyone builds an economy first; personalities show after.
  const opening = w.tick < Math.max(OPENING.ticks / moveOf(w), pace?.openingEnd(w, me) ?? 0);
  t.opening = opening;

  // Counter-picking: value the nest type that beats what rivals are fielding
  // (Spire vs Tanks, Forge vs Dots, Hive vs Lancers).
  const mix = [0, 0, 0, 0];
  let mixTotal = 0;
  for (let i = 0; i < w.n; i++) {
    if (!w.alive[i] || w.owner[i] === NEUTRAL || w.teamOf[w.owner[i]] === myTeam) continue;
    mix[w.kind[i]]++;
    mixTotal++;
  }
  const share = (k: number) => (mixTotal > 20 ? mix[k] / mixTotal : 0);
  const counterBonus = [
    1 + 1.2 * share(Kind.Lancer), // Hive (Dots) beats Lancers
    1 + 1.2 * share(Kind.Dot), // Forge (Tanks) beats Dots
    1 + 1.2 * share(Kind.Tank), // Spire (Lancers) beats Tanks
    1,
    1,
  ];

  let best: Nest | null = null;
  let bestScore = -Infinity;
  let bestNeed = 0;
  let bestDist = 0;
  // Best target we can afford right now, so small bots still act.
  let fallback: Nest | null = null;
  let fallbackScore = -Infinity;
  let fallbackNeed = 0;
  let fallbackDist = 0;
  // Supply blocked: a capped army only has value if it's used, so keep a
  // thinner reserve, take riskier fights and reach for more nests.
  const capped = myUnits >= supplyCap(w, me) * SUPPLY_BOT.near;
  const guard = cit ? Math.floor(total * CITADEL_BOT.reserve) : 0;
  // Dots guarding a nest by an ally's Danger flag (#451) are part of the reserve.
  const reserve = Math.max(guard, threatened ? 0 : Math.max(0, Math.floor(total * b.p.reserve * (capped ? SUPPLY_BOT.reserve : 1) * (opening ? b.d.openReserve : 1)) - t.guarded));
  t.guard = guard;
  t.reserve = reserve;
  // At the slower pace, dots count for their strength, as the defenders in `need` do (#456); the reserve too.
  const worth = pace?.worth(w, t) ?? 1;
  const available = (idle.length - used.size - reserve) * worth;
  // A passive bot keeps to the nests nearer its home than any rival's.
  const rivalHomes = b.cfg.passive ? w.nests.filter((n) => n.capital && n.owner >= 0 && n.owner !== NEUTRAL && w.teamOf[n.owner] !== myTeam) : [];
  // A gentle bot leaves players alone outside its turn (#117).
  const gentle = b.d.gentle;
  const players = gentle ? playerMask(w) : 0;
  const open = playersOpen(b, w, players);
  if (gentle && !open) recallFromPlayers(b, w, mine, players);
  for (const n of w.nests) {
    if (n.owner >= 0 && w.teamOf[n.owner] === myTeam) continue;
    const player = !!gentle && isPlayer(players, n.owner);
    if (player && !open) continue;
    if (b.cfg.passive) {
      if (n.owner >= 0 && n.owner !== NEUTRAL) continue;
      const mineD = (n.x - hx) ** 2 + (n.y - hy) ** 2;
      if (rivalHomes.some((r) => (n.x - r.x) ** 2 + (n.y - r.y) ** 2 < mineD)) continue;
    }
    if (pace?.holdsOff(b, w, n)) continue;
    const def = hostile[n.id];
    let value = n.type === NestType.Bastion ? 0.95 * b.p.bastion : n.type === NestType.Hive ? 1 : 1.1;
    // A warlord in its stronghold stays near its walls instead of racing for the map.
    if (cit && (n.x - cit.x) ** 2 + (n.y - cit.y) ** 2 > CITADEL_BOT.home ** 2) value *= CITADEL_BOT.far;
    // A player's nest comes a level lower once taken (#460).
    value *= 0.6 + 0.4 * (LEVEL_BOT.expectDrop && dropsOnTake(w, n, myTeam) ? n.level - 1 : n.level);
    value *= counterBonus[n.type];
    value *= flagValue(b, w, n);
    // An ally's Danger (#451): avoided, or its enemies counted when we outnumber them.
    const [avoid, danger] = dangerWeigh(t, n, available);
    value *= avoid;
    const key = w.keys.includes(n.id);
    if (key) value *= w.keySealUntil > w.tick ? KEY_BOT.sealed : KEY_BOT.value;
    let margin = b.d.margin * b.p.margin * (capped ? SUPPLY_BOT.margin : 1);
    if (capped) value *= SUPPLY_BOT.value;
    if (n.owner === NEUTRAL || n.owner < 0) value *= opening ? Math.max(b.p.neutral, OPENING.neutral) : b.p.neutral;
    else {
      value *= opening ? OPENING.enemy : b.p.enemy;
      // Picking on the weakest only pays with several rivals; in a
      // three-way it just hands the game to the third player.
      // (Not a player, for a gentle bot: a beginner who's behind isn't piled on.)
      if (!player && n.owner === weakest && rivals > 3) value *= b.p.weakest;
      // Third-party: a nest under attack by someone else is softened up.
      if (!player && n.contested && hostileNotOwner(n)) value *= b.p.vulture;
      // Gentle with players: they're worth less, and a beginner who's behind isn't piled on or finished off.
      if (player) value *= gentle!.players;
      else if (n.owner === leader) value *= leaderBonus;
      value /= 1 + (CROWD.k * pressure[n.owner]) / Math.max(CROWD.minArmy, myUnits);
      // Early on, fight your neighbors: nobody crosses the map to jump one player.
      if (rivals > 2 && w.tick < RUNAWAY.afterTicks && homeDist[n.owner] > 0) {
        value *= 1 - CROWD.neighbor * (1 - nearestRival / homeDist[n.owner]);
      }
      // A team about to win by domination is everyone's problem.
      // With key nests, only a key nest slows it.
      if (w.domTicks[w.teamOf[n.owner]] > 0 && (!w.keys.length || key)) {
        value *= DOM_BOT.value;
        margin = Math.min(margin, DOM_BOT.margin);
      }
      if (!player && straggler(n.owner)) {
        value *= 2.4;
        margin = Math.min(margin, 1.1);
      }
    }
    // Domination (#401): the key nest to break an enemy's hold at.
    if (n.id === t.keyFocus) [value, margin] = keyPush(b, t, value, margin);
    // Walking distance, so a nest behind a wall counts as far as it is, and farther when dots walk slower:
    // bots crossed the map for a nest that had been taken by the time they got there (#456).
    const dist = w.terrain.pathDist(hx, hy, n.x, n.y, w.tick) / moveOf(w);
    let score = value / (def + 4) / (1 + (dist / 420) * b.p.reach);
    if (n.id === b.focus) score *= 1.25; // stick with a plan
    score *= 1 + (b.rng.next() - 0.5) * b.d.noise;
    const need = (def + danger) * margin + 4 + n.level * 2;
    if (score > bestScore) {
      bestScore = score;
      best = n;
      bestNeed = need;
      bestDist = dist;
    }
    if (need <= available && score > fallbackScore) {
      fallbackScore = score;
      fallback = n;
      fallbackNeed = need;
      fallbackDist = dist;
    }
  }

  // Prefer the best target; if we can't afford it, take the best
  // affordable one when it is at least half as good. At the slower pace, only one about as near: else save up.
  if (best && available < bestNeed && fallback && fallbackScore >= bestScore * 0.5 && !pace?.tooFar(fallbackDist, bestDist)) {
    best = fallback;
    bestNeed = fallbackNeed;
  }
  if (best && available >= bestNeed) {
    b.focus = best.id;
    const walls = w.walls?.length ? wallsBot().wallDefence(w, me) : null;
    const want = Math.min(available, bestNeed * b.d.push + 8), count = want / worth;
    // Drawn walls (#534): Spears first into a walled nest; a closed ring is hit at its weakest segment.
    const walled = w.walls?.length && walls && walls[best.id] > 0;
    const pre = walled ? wallsBot().spearsFirst(w, t, best, count) : [];
    const group = pace ? pace.muster(w, t, best.x, best.y, want, pre) : pre.length ? pre.concat(take(best.x, best.y, count - pre.length, 1e9)) : take(best.x, best.y, count, 1e9);
    // Not at the slower pace: the bot rests once it has attacked, and nothing would send dots stopped
    // outside the wall on in. Sent at the nest, they break the wall in their way and go through.
    const aim = walled && !pace ? wallsBot().wallAim(w, me, best) : null;
    // Into a held chamber: gather outside its mouth first instead of trickling in single file.
    const rival = best.owner >= 0 && best.owner !== NEUTRAL;
    const stage = mouths && CHOKE_BOT.stage && (pace?.strength(w, group) ?? group.length) >= 6 && (rival || hostile[best.id] >= 4) ? stageFor(b, w, group, best, mouths[best.id]) : null;
    pace?.startRest(b, w, best);
    // The slower pace: a big attack gathers in the open first, where its target can see it coming.
    if (!stage && pace?.gather(b, w, t, group, best)) {
      // staging.ts sends it in
    } else if (stage) {
      const uids = group.map((s) => w.uid[s]);
      b.issue(w, { t: 'move', p: me, units: uids, x: stage.sx, y: stage.sy, nest: -1 });
      b.staged.push({ uids, size: uids.length, target: best.id, x: stage.sx, y: stage.sy, until: w.tick + stageTicks(w) });
    } else {
      // a long walk to a target the team holds a nest beside: a gate first, and the order routes through it (#407)
      if (w.warpOn) warpFor(b, w, t, 'attack', group, best.x, best.y);
      if (aim && group.length) b.issue(w, { t: 'move', p: me, units: group.map((s) => w.uid[s]), x: aim[0], y: aim[1], nest: -1 });
      else send(group, best);
      if (b.d.powers && group.length > 0) supportAttack(b, w, group, best);
    }
  }
}
