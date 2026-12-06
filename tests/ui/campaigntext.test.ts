import { describe, expect, it } from 'vitest';
import { bloomLabel, nodeSetup, warlordOf } from '../../src/campaign/battle';
import { BATTLE_TYPES, battleType, briefingFor, type BattleType } from '../../src/campaign/briefings';
import { MAX_FIELDED, MAX_ROSTER, PACKS, UNLOCK_TEXT, type BroodEvent } from '../../src/campaign/broods';
import { debriefTitle } from '../../src/campaign/debrief';
import { lossCause } from '../../src/campaign/defeat';
import { FORT_TEXT, KIND_LABEL, KIND_TEXT } from '../../src/campaign/kinds';
import { PLAYTESTS } from '../../src/campaign/playtest';
import { REWARDS } from '../../src/campaign/rewards';
import { DIFFICULTIES, RUN_DIFFICULTY, newRun, type RunState } from '../../src/campaign/run';
import * as T from '../../src/campaign/text';
import { CAMP_HINT, GLOSSARY, TOUR, stepText } from '../../src/campaign/tour';
import { TRAITS } from '../../src/campaign/warlords';
import { lossNote, lossShort, retryNote } from '../../src/ui/campaign/costs';
import { NODE_KEY } from '../../src/ui/campaign/nodelook';
import { nodeStatus } from '../../src/ui/campaign/nodestatus';
import { createWorld } from '../../src/sim/setup';

/**
 * The campaign's words (#298): one name per thing, and short prompts. These sweep every text
 * helper the run screens use, so a retired word or a long line doesn't creep back in.
 */

const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
const words = (s: string) => plain(s).split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;

/** Words docs/campaign.md retires from player text: a map point is a territory, the Bloom sends waves, enemies aren't rivals. */
const RETIRED = /\b(nodes?|squads?|units?|rivals?|swarms|hops?|road)\b|Phase 1/i;

const runs: RunState[] = DIFFICULTIES.flatMap((d) => ['alpha', 'beta', 'gamma'].map((s) => newRun(`${s}-${d}`, 0, 'swarm', 0, d)));

function battleOf(type: BattleType): { run: RunState; node: number } {
  const scene = (id: string) => {
    const s = PLAYTESTS.find((p) => p.id === id)!.make(0);
    if (s.kind !== 'battle') throw new Error(id);
    return { run: s.run, node: s.node };
  };
  if (type === 'hold') return scene('hold-early');
  if (type === 'stronghold') return scene('hold-ironhide');
  if (type === 'finale') return scene('finale-lords');
  for (let k = 0; k < 50; k++) {
    const run = newRun(`brief-${k}`, 0, 'swarm', 0);
    for (const n of run.nodes)
      if (n.kind === type && !warlordOf(run, n.id)?.citadel && battleType(createWorld(nodeSetup(run, n.id))) === type) return { run, node: n.id };
  }
  throw new Error(`no ${type} battle`);
}

/** Body text: tour steps, briefings, card lines. */
function bodies(): [string, string][] {
  const out: [string, string][] = [];
  for (const run of runs) {
    for (const s of [...TOUR, ...CAMP_HINT]) out.push([`tour ${s.id}`, stepText(s, run)]);
    for (const n of run.nodes) {
      out.push([`status ${n.id}`, nodeStatus(run, n.id)]);
      out.push([`bloom ${n.id}`, bloomLabel(run, n.id)]);
      if (n.kind !== 'start') out.push([`loss ${n.id}`, lossNote(run, n.id)], [`short ${n.id}`, lossShort(run, n.id)], [`retry ${n.id}`, retryNote(run, n.id)]);
    }
    out.push(['loss cause', lossCause({ ...run, lostTo: 'bloom' })], ['debrief', debriefTitle(run, run.nodes[run.at], true, { warlords: [] } as never).text]);
  }
  for (const type of BATTLE_TYPES) {
    const { run, node } = battleOf(type);
    const lord = warlordOf(run, node);
    const m = briefingFor(createWorld(nodeSetup(run, node)), run.nodes[node].kind, lord ? { name: lord.name, trait: lord.trait, text: lord.text } : undefined)!;
    m.steps.forEach((s, i) => out.push([`brief ${type} ${i}`, s.text.desktop], [`brief ${type} ${i} (touch)`, s.text.mobile]));
  }
  for (const k of Object.keys(KIND_TEXT) as (keyof typeof KIND_TEXT)[]) {
    out.push([`kind ${k}`, KIND_TEXT[k]]);
    // Only Conquest and Domination territories are ever strongholds.
    if (FORT_TEXT[k]) out.push([`fort ${k}`, FORT_TEXT[k]!], [`stronghold ${k}`, T.winText(k, true)]);
  }
  for (const g of GLOSSARY) out.push([`glossary ${g.term}`, g.text]);
  for (const r of REWARDS) out.push([`reward ${r.id}`, `${r.text}${'cost' in r && r.cost ? ` ${r.cost}` : ''}`]);
  for (const t of Object.values(TRAITS)) out.push([`trait ${t.name}`, `${t.text} ${t.trophy.text}`]);
  for (const d of DIFFICULTIES) out.push([`difficulty ${d}`, RUN_DIFFICULTY[d].blurb]);
  for (const p of Object.values(PACKS)) out.push([`pack ${p.name}`, p.blurb]);
  const e: BroodEvent = { name: 'Ash', kind: 0, what: 'grew', size: 12 } as BroodEvent;
  for (const [what, f] of Object.entries(T.EVENT_TEXT)) out.push([`event ${what}`, f({ ...e, what } as BroodEvent)]);
  out.push(['hub', T.HUB_INTRO], ['seed', T.SEED_HINT], ['warn', T.campWarning(40)], ['empty', T.REWARDS_EMPTY], ['starter', T.STARTER_HINT]);
  out.push(['siege', T.siegeText(240, 20, 12)], ['keys', T.keyNestsText(3, 60, 50)], ['stronghold', T.strongholdText(40, 'Spawns 25% faster')], ['rescue', T.rescueText(0, true)]);
  return out;
}

/** Labels and hints: headings, buttons, tooltips, key entries. */
function labels(): [string, string][] {
  return [
    ...Object.entries(KIND_LABEL),
    ...Object.entries(NODE_KEY),
    ...Object.entries(UNLOCK_TEXT),
    ['map hint', T.MAP_HINT],
    ['camp title', T.CAMP_TITLE],
    ['briefs title', T.BRIEFS_TITLE],
    ['starter title', T.STARTER_TITLE],
    ['hold enemies', T.HOLD_ENEMIES],
    ['checkpoint', T.checkpointText(false)],
  ];
}

describe('campaign words (#298)', () => {
  // Every offender at once, so a failure lists them all.
  const over = (list: [string, string][], max: number) => [...new Set(list.filter(([, s]) => words(s) > max).map(([w, s]) => `${w} (${words(s)}): ${plain(s)}`))];

  it('uses one name per thing: no retired words', () => {
    expect([...new Set([...bodies(), ...labels()].filter(([, s]) => RETIRED.test(plain(s))).map(([w, s]) => `${w}: ${plain(s)}`))]).toEqual([]);
  });

  it('keeps body text to 25 words', () => {
    expect(over(bodies(), 25)).toEqual([]);
  });

  it('keeps labels and hints to 12 words', () => {
    expect(over(labels(), 12)).toEqual([]);
  });

  it("the tour's roster counts match the rules", () => {
    const run = runs[0];
    const broods = stepText(TOUR.find((s) => s.id === 'broods')!, run);
    expect(broods).toContain(`up to ${MAX_ROSTER}`);
    expect(broods).toContain(`up to ${MAX_FIELDED}`);
    expect(GLOSSARY.find((g) => g.term === 'Broods')!.text).toContain(`up to ${MAX_ROSTER}, ${MAX_FIELDED} fielded`);
  });

  it('says the start is the start, and camp means the shop', () => {
    expect(KIND_LABEL.start).toBe('Start');
    expect(T.STARTER_TITLE).toBe('Choose your broods');
    expect(PACKS.swarm.name).toBe('Swarmers');
  });

  it('a full roster turns a rescue into a swap', () => {
    expect(T.rescueText(0, false)).toMatch(/rescue a \w+ brood/);
    expect(T.rescueText(0, true)).toMatch(/swap in \(roster full\)/);
  });
});
