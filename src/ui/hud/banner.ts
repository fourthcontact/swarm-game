/**
 * Domination in the HUD: the key nests' strip in the top bar (#232, #239) and
 * the big countdown panel for a side about to win (#254). Split out of hud.ts
 * in #336.
 */
import { hex, type GameView } from '../../game/view';
import { paletteVersion } from '../../render/palette';
import { dominationBanner, dominationStatus, keyEta, keyHeld, keyRate, keyScoring, keyTarget, keyTeam, soonestKeyWin, KEYS, TICK_HZ } from '../../sim/index';
import type { DominationStatus } from '../../sim/modes/keys';
import { formatSecs } from '../common/format';
import { setHtml, setStyle, setText, setTitle } from '../common/patch';
import { teamName, verb, type TeamLayout } from './teams';

/** What your side is doing about the key nests, for the strip's line. */
export interface KeyLineState {
  /** ticks until the key nests open; 0 once they have */
  sealLeft: number;
  /** a spectator, with no side of their own */
  watching: boolean;
  /** key nests your side scores on, and holds */
  rate: number;
  held: number;
  /** the most key nests any side holds */
  topHeld: number;
  /** of the key nests: how many */
  total: number;
  /** yours under attack */
  fought: number;
  /** some held by your side, their control still filling */
  securing: boolean;
}

/** The key strip's line: what your side should do next. Holding but not strictly the most scores nothing (#255). */
export function keyLine(s: KeyLineState): string {
  const clock = (t: number) => formatSecs(Math.ceil(t / TICK_HZ));
  return s.sealLeft > 0
    ? `Key nests open in ${clock(s.sealLeft)}`
    : s.watching
      ? 'Key nests'
      : s.rate > 0
        ? `Key nests: you score on ${s.rate} of ${s.total}`
        : s.held > 0
          ? s.held === s.topHeld
            ? 'Key nests: tied, take another to score'
            : 'Key nests: a rival holds more, take theirs'
          : s.fought > 0
            ? 'Key nests: contested, clear them to score'
            : s.securing
              ? 'Key nests: securing yours'
              : 'Key nests: take one to score';
}

/**
 * The domination panel's line (#74: in a team match it names the team). Phones
 * get the short key-nest line (#254): the banner shouldn't cover the fight it's about.
 */
export function dominationHtml(ds: DominationStatus, who: { name: string; plural: boolean }, mine: boolean, nests: number): string {
  return ds.keys
    ? `<b>${who.name} ${verb(who, 'is', 'are')} about to win</b><span class="dom-more"> · ${mine ? 'hold your key nests' : 'take or contest their key nests'} (${ds.held} of ${ds.need})</span><span class="dom-less"> · ${mine ? 'hold them' : 'take their key nests'}</span>`
    : mine
      ? `<b>${who.name} ${verb(who, 'is', 'are')} dominating</b> · hold ${ds.need} of ${nests} nests`
      : `<b>${who.name} ${verb(who, 'is', 'are')} dominating</b> · take back ${ds.toBreak} nest${ds.toBreak > 1 ? 's' : ''} to stop it`;
}

/**
 * Domination's key nests (#232), from the start: a pip for each in its
 * holder's color (gold while nobody holds it), and what your side is doing
 * about them. Next to the pips, a slim score bar per side (#239): its share
 * of the target, a small pip per key nest it scores on now, and the
 * leader's time to win at its rate. That replaces the nest share (it doesn't
 * win here); the big countdown panel comes back only in the last
 * `KEYS.banner` of a side's run (#254), and its bar flashes.
 */
export class KeyStrip {
  private readonly el: HTMLElement;
  private readonly pips: HTMLElement;
  private readonly bars: HTMLElement;
  private readonly eta: HTMLElement;
  private readonly text: HTMLElement;
  private keySig = '';
  private barSig = '';
  /** when each side's score bar stops flashing (ms, performance.now) */
  private flashUntil = new Map<number, number>();
  /** the side past KEYS.threat last update, to flash its bar as it gets there */
  private threatTeam = -1;

  constructor(private readonly root: HTMLElement) {
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.el = q('.keystrip');
    this.pips = q('.ks-pips');
    this.bars = q('.ks-bars');
    this.eta = q('.ks-eta');
    this.text = q('.ks-text');
  }

  update(g: GameView, layout: TeamLayout): void {
    const w = g.world;
    const on = w.keys.length > 0;
    this.el.hidden = !on;
    this.root.classList.toggle('has-keys', on);
    if (!on) return;
    const clock = (t: number) => formatSecs(Math.ceil(t / TICK_HZ));
    const target = keyTarget(w);
    const title = `Key nests, marked in gold on the map. Only the side holding the most of them uncontested scores; a tie at the top scores nothing. Holding all ${w.keys.length} wins in ${clock(target / w.keys.length)}, holding one alone in ${clock(target)}. The bars show each side's score; the first to fill its bar wins.`;
    setTitle(this.el, title);
    const myTeam = g.human >= 0 ? w.teamOf[g.human] : -1;
    const sealed = w.keySealUntil > w.tick;
    let fought = 0, sig = `${paletteVersion}${sealed ? 's' : ''}`;
    const pips: string[] = [];
    for (const k of w.keys) {
      const n = w.nests[k];
      const team = keyTeam(w, k);
      const ours = team >= 0 && team === myTeam;
      const scores = keyScoring(w, k);
      if (ours && n.contested) fought++;
      // contested: rivals at it (held or not); taking: held, its control still filling
      const cls = [ours ? 'mine' : '', team >= 0 ? 'held' : '', n.contested ? 'contested' : team >= 0 && !scores ? 'taking' : ''].filter(Boolean).join(' ');
      sig += `${team >= 0 ? n.owner : '-'}${cls}|`;
      pips.push(`<i class="${cls}" style="--c:${team >= 0 ? hex(n.owner) : '#f2c45c'}"></i>`);
    }
    if (sig !== this.keySig) {
      this.keySig = sig;
      this.pips.innerHTML = pips.join('');
    }
    this.el.classList.toggle('sealed', sealed);

    // A bar per side, yours first (the team strip's order), in its color: yours, or its first member still in.
    const sides = layout.groups.map((t) => {
      const face = t.mine && g.human >= 0 ? g.human : (t.members.find((f) => !w.factions[f].eliminated) ?? t.members[0]);
      const out = t.members.every((f) => w.factions[f].eliminated);
      const score = w.keyScore[t.team];
      const rate = out ? 0 : keyRate(w, t.team);
      const held = out ? 0 : keyHeld(w, t.team);
      return { t, face, out, score, rate, held, eta: out ? Infinity : keyEta(w, t.team) };
    });
    // Holding key nests but not strictly the most scores nothing (#255): the titles and the strip say why.
    const topHeld = Math.max(0, ...sides.map((s) => s.held));
    const bsig = paletteVersion + sides.map((s) => `${s.t.team}:${s.face}:${s.t.mine ? 1 : 0}`).join('|');
    if (bsig !== this.barSig) {
      this.barSig = bsig;
      this.bars.innerHTML = sides
        .map(
          (s) =>
            `<div class="kb${s.t.mine ? ' mine' : ''}" style="--c:${hex(s.face)}"><span class="kb-name">${teamName(w, g.human, s.face, layout).name}</span><span class="kb-track"><i></i></span><span class="kb-pct"></span><span class="kb-rate"></span></div>`,
        )
        .join('');
    }
    setStyle(this.bars, '--nk', String(w.keys.length));
    // More than four sides: thinner bars, so the top bar stays as slim as Conquest's on a phone.
    this.bars.classList.toggle('many', sides.length > 4);
    // The leader (#250): the side still in that wins soonest at its rate; while nobody scores, the top score.
    // Past the threat line it is the side the sim marks (its domStart toast), by the same rule.
    const lead = soonestKeyWin(sides.filter((s) => !s.out));
    const threat = lead && lead.score >= KEYS.threat * target ? lead.t.team : -1;
    const now = performance.now();
    // Flash a side's bar as it passes the threat line (the domStart toast says it).
    if (threat >= 0 && threat !== this.threatTeam) this.flashUntil.set(threat, now + 3000);
    this.threatTeam = threat;
    // Close to winning: the big banner's window (#254); eta is Infinity while a side doesn't score.
    const near = (s: (typeof sides)[number]) => s.eta <= KEYS.banner;
    sides.forEach((s, k) => {
      const row = this.bars.children[k] as HTMLElement;
      const fill = (row.children[1] as HTMLElement).children[0] as HTMLElement;
      const pct = Math.min(100, (100 * s.score) / target);
      setStyle(fill, 'width', `${pct}%`);
      setText(row.children[2] as HTMLElement, `${Math.floor(pct)}%`);
      const rate = row.children[3] as HTMLElement;
      if (rate.childElementCount !== s.rate) rate.innerHTML = '<b></b>'.repeat(s.rate);
      row.classList.toggle('out', s.out);
      row.classList.toggle('lead', s === lead);
      row.classList.toggle('scoring', s.rate > 0);
      row.classList.toggle('alarm', near(s) || (this.flashUntil.get(s.t.team) ?? 0) > now);
      const who = teamName(w, g.human, s.face, layout);
      setTitle(row, `${who.name}: ${Math.floor((100 * s.score) / target)}% of the way to a key-nest win${s.rate > 0 ? `, on ${s.rate} key nest${s.rate > 1 ? 's' : ''} now: wins in ${clock(s.eta)}` : s.held > 0 ? `; holds ${s.held} key nest${s.held > 1 ? 's' : ''}, ${s.held === topHeld ? 'tied for the most' : 'not the most'}, so it isn't scoring` : ''}`);
    });
    // The leader's time to win at its rate, in its color.
    const eta = lead && lead.rate > 0 ? clock(lead.eta) : '';
    setText(this.eta, eta);
    if (lead) setStyle(this.eta, '--c', hex(lead.face));
    setTitle(this.eta, lead && eta ? `${teamName(w, g.human, lead.face, layout).name} would win in ${eta} at this rate` : '');

    // A side about to win: the big banner says it (#254).
    setText(
      this.text,
      keyLine({
        sealLeft: sealed ? w.keySealUntil - w.tick : 0,
        watching: g.human < 0,
        rate: myTeam >= 0 ? keyRate(w, myTeam) : 0,
        held: myTeam >= 0 ? keyHeld(w, myTeam) : 0,
        topHeld,
        total: w.keys.length,
        fought,
        securing: w.keys.some((k) => keyTeam(w, k) === myTeam),
      }),
    );
  }
}

/** Domination: a big countdown nobody can miss, with what to do about it. */
export class DominationPanel {
  /** the panel: the HUD measures its height to put toasts under it */
  readonly el: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.el = root.querySelector<HTMLElement>('.dom')!;
  }

  update(g: GameView, layout: TeamLayout): void {
    const w = g.world;
    // Key nests (#239) show their score bars in the top bar; the panel only in a side's last stretch (#254).
    const ds = dominationStatus(w);
    const banner = dominationBanner(ds);
    setStyle(this.el, 'display', banner ? 'block' : 'none');
    this.root.classList.toggle('dom-on', banner);
    // Under the key strip, and toasts under it: the HUD's measure() places them.
    if (!ds || !banner) return;
    const mine = ds.team === w.teamOf[g.human];
    const secs = Math.ceil(ds.left / TICK_HZ);
    setStyle(this.el, '--c', hex(ds.face));
    this.el.classList.toggle('urgent', secs <= 10);
    this.el.classList.toggle('mine', mine);
    setText(this.el.children[0] as HTMLElement, formatSecs(secs));
    setHtml(this.el.children[1] as HTMLElement, dominationHtml(ds, teamName(w, g.human, ds.face, layout), mine, w.nests.length));
    setStyle((this.el.children[2] as HTMLElement).children[0] as HTMLElement, 'width', `${100 * ds.frac}%`);
  }
}
