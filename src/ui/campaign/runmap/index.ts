/** The run map (#62): move, preview a node, watch the Bloom advance. */

import { broodPick } from '../../broodpick';
import { nodeActions, nodeStatus } from '../../nodestatus';
import type { AudioEngine } from '../../../audio/engine';
import { mountCreatures } from '../../../art/creature';
import { MapFx, battleMapCanvas, cardMap, sigilCanvas } from '../../runmapfx';
import { bloomLabel, keyNests, rivals, siegeFor, warlordOf, type Rival } from '../../../campaign/battle';
import { FORTRESS_LABEL } from '../../../sim/modes/fortify';
import { STRONGHOLD_WEIGHT, TRAITS } from '../../../campaign/warlords';
import { KIND_LABEL } from '../../../campaign/kinds';
import {
  CAMP_TITLE,
  HOLD_ENEMIES,
  MAP_HINT,
  checkpointText,
  enemiesText,
  keyNestsText,
  rescueText,
  siegeText,
  strongholdText,
  walledText,
  winText,
} from '../../../campaign/text';
import { renderScale } from '../../../render/resolution';
import {
  stranded,
  revealed,
  warlordAt,
  warlordFighting,
  RUN_DIFFICULTY,
  difficultyOf,
  type RunNode,
  type RunState,
} from '../../../campaign/run';
import { MAX_ROSTER } from '../../../campaign/broods';
import { KEYS, TICK_HZ } from '../../../sim/constants';
import { stepsFor, type TourCamp, type TourKind, type TourFocus, type TourMark } from '../../../campaign/tour';
import { mountTour, runHowTo, type Tour } from '../../runtour';
import { onRival, rivalStrip, showBigMap, showRival } from '../../battlepeek';
import { el, esc, onDispose } from '../../common/dom';
import { CAVE_LABEL, SIZE_LABEL, TERRAIN_LABEL } from '../../common/labels';
import { mapSheet } from '../../mapsheet';
import { camView, homeCam, homePoint, spanZoom, type Cam, type View } from '../../mapcam';
import { FACTION_HEX } from '../../../content/factions';
import { DIFFICULTY_NAMES } from '../../../sim/ai/bot';
import { isMobile } from '../../common/mobile';
import { stillMotion } from '../../common/motion';
import { marchGate } from '../march';
import { FogLayer } from './fog';
import { FramePace } from '../pace';
import { CAMP_AT, drawMap } from './draw';
import { campModal, woundBadge, type CampEl, type CampTab } from '../camp';

export interface MapIntro {
  /** the Bloom time before this turn, to animate it growing */
  from: number;
  /** nodes it swallowed this turn */
  fresh: number[];
  /** seconds to wait before playing it: the screen is still fading in (#299) */
  delay?: number;
}

export function runMap(
  run: RunState,
  sfx: AudioEngine,
  h: { go: (id: number, fielded: number[]) => void; leave: () => void; save: () => void; toured?: (kind: TourKind) => void; checked?: () => void },
  intro: MapIntro | null = null,
  /** open with the map tour (#217) or the camp reminder (#251) */
  tour: TourKind | null = null,
): HTMLDivElement {
  const m = el(`
    <div class="screen modal runmap">
      <div class="runmap-frame">
        <header>
          <div class="run-title"><b>${esc(run.seedText)}</b><span class="diff">${RUN_DIFFICULTY[difficultyOf(run)].name} ·</span><span class="turn">turn ${run.turn}</span></div>
          <button class="small run-stats" data-a="camp" title="${CAMP_TITLE}"></button>
          <button class="small" data-a="howto" title="How to play" aria-label="How to play">?</button>
          <button class="small" data-a="leave">← All runs</button>
        </header>
        <div class="map-wrap">
          <canvas class="map-fog"></canvas>
          <canvas class="map-canvas"></canvas>
          <p class="map-hint">${MAP_HINT}</p>
          <div class="node-veil" hidden><div class="card node-card" role="dialog"></div></div>
        </div>
      </div>
    </div>`);
  const c = m.querySelector('.map-canvas') as HTMLCanvasElement;
  const fog = new FogLayer(m.querySelector('.map-fog') as HTMLCanvasElement);
  const veil = m.querySelector('.node-veil') as HTMLElement;
  const panel = m.querySelector('.node-card') as HTMLElement;
  // Tapping off the card closes it.
  veil.addEventListener('pointerdown', (e) => {
    if (e.target === veil) close();
  });
  const close = () => {
    selected = null;
    veil.hidden = true;
    sheet.drop();
  };
  const stats = m.querySelector('.run-stats') as HTMLButtonElement;
  // Biomass on the camp's own button (#272): what you have, and where to spend it. Your broods live in the camp.
  // ✚n on the camp's button (#296): wounded broods, lit when a heal is affordable. No nagging on leave.
  const showStats = () =>
    (stats.innerHTML = `<span class="camp-icon" aria-hidden="true">⛺</span><span class="biomass"><b>${run.biomass}</b> <span class="lbl">biomass</span></span>${woundBadge(run)}`);
  showStats();
  const gate = marchGate();
  // Leaving mid-march would fade to the hub and then start the battle anyway (#309).
  const leave = m.querySelector('[data-a=leave]') as HTMLButtonElement;
  const howto = m.querySelector('[data-a=howto]') as HTMLButtonElement;
  leave.addEventListener('click', () => gate.idle(h.leave));
  // Not mid-march (the move's broods and price are already set) nor mid-tour (it drives the camp itself).
  stats.addEventListener('click', () => run.status === 'active' && !gate.moving && !active && camp());
  let campEl: CampEl | null = null;
  const closeCamp = () => {
    campEl?.remove();
    campEl = null;
    // Spending at the camp can leave no way on (#253): let the app end the run.
    if (stranded(run)) h.checked?.();
  };
  const camp = (tab: CampTab = 'broods', quiet = false) => {
    close();
    // The tour plays its own step sound, and moves between tabs of the camp it already opened.
    if (campEl && quiet) return campEl.show(tab);
    if (!quiet) sfx.mapSelect();
    campEl?.remove();
    campEl = campModal(run, sfx, { save: h.save, changed: showStats, close: closeCamp }, tab);
    m.querySelector('.map-wrap')!.append(campEl);
  };

  let selected: number | null = null;
  let hover: number | null = null;
  let view: View = { s: 1, ox: 0, oy: 0 };
  const fresh = new Set(intro?.fresh ?? []);
  const fx = new MapFx(run);
  /** The header's ways out wait while the swarm marches (#309). */
  const lockHeader = (on: boolean) => {
    leave.disabled = on;
    howto.disabled = on;
    stats.disabled = on;
  };
  /** Your dots stream along the link to the new node, then the move happens. */
  const march = (n: RunNode, fielded: number[]) => {
    if (gate.moving) return;
    close();
    sfx.march();
    // Reduced motion (#299): no dots streaming along the link, the move comes at once.
    const wait = still ? 0 : fx.swarm.go(run.nodes[run.at], n, (performance.now() - t0) / 1000);
    lockHeader(true);
    gate.start(
      wait * 1000,
      () => h.go(n.id, fielded),
      (err) => {
        // Never strand the map mid-march: put the swarm back and let the player try again.
        console.error('run move failed', err);
        fx.swarm.stop();
        lockHeader(false);
      },
    );
  };
  const t0 = performance.now();
  const still = stillMotion();
  let swallowSounded = false;

  const sheet = mapSheet({
    canvas: c,
    panel,
    veil,
    screen: m,
    dpr: renderScale,
    cam: () => cam,
    view: () => view,
    flying: () => fly?.to ?? null,
    glide: (to) => cam && (fly = { from: { ...cam }, to, t0: performance.now() }),
    settle: (to) => camView(c.width, c.height, to, 0, homePoint(run)),
    chosen: () => (selected === null ? null : run.nodes[selected]),
  });

  const preview = () => {
    veil.hidden = selected === null || run.status !== 'active';
    if (veil.hidden || selected === null) return sheet.drop();
    const n = run.nodes[selected];
    const taken = run.visited.includes(n.id);
    const dead = run.swallowed.includes(n.id);
    const rows: string[] = [];
    let foes: Rival[] = [];
    // A standing warlord's stronghold (#100) is its own kind of battle.
    const fortress = !taken && !dead && warlordAt(run, n.id)?.stronghold === n.id;
    if (n.kind !== 'start' && !taken && !dead) {
      foes = rivals(run, n.id);
      rows.push(
        n.kind === 'hold'
          ? `<dt>Enemies</dt><dd>${HOLD_ENEMIES}</dd>`
          : `<dt>Enemies</dt><dd>${enemiesText(n.rivals)} · ${DIFFICULTY_NAMES[n.difficulty]}${rivalStrip(foes, true, 'small', true)}</dd>`,
      );
      // Strongholds and Hold the line are fortresses, each in its own style (#67).
      const fort = fortress || n.kind === 'hold' ? cardMap(run, n).fortress : undefined;
      const ground = fort ? walledText(FORTRESS_LABEL[fort.style]) : CAVE_LABEL[n.caves];
      rows.push(`<dt>Map</dt><dd>${SIZE_LABEL[n.size]} · ${ground} · ${TERRAIN_LABEL[n.terrain]}<button class="battle-map-slot" data-a="bigmap" aria-label="Show the battle map large"><span class="enlarge">⤢ ${isMobile() ? 'Tap' : 'Click'} to enlarge</span></button></dd>`);
      if (n.kind === 'hold') {
        const sg = siegeFor(run, n.depth);
        rows.push(`<dt>Siege</dt><dd>${siegeText(sg.seconds, sg.every, sg.size)}</dd>`);
      }
      // #87: what wins it.
      if (n.kind === 'domination' && !fortress) rows.push(`<dt>Key nests</dt><dd>${keyNestsText(keyNests(n.rivals), KEYS.seal / TICK_HZ, Math.round((KEYS.garrison - 1) * 100))}</dd>`);
      rows.push(`<dt>Bloom</dt><dd>${bloomLabel(run, n.id)}</dd>`);
      const lord = warlordOf(run, n.id);
      if (lord) {
        const weak = lord.weakened ? ` · weakened ×${lord.weakened} by the Bloom` : '';
        const where = n.kind === 'finale' ? 'joins the finale · ' : '';
        rows.push(`<dt>Warlord</dt><dd><b style="color:${FACTION_HEX[lord.faction]}">♛ ${esc(lord.name)}</b> · ${where}${esc(lord.text)}${weak}</dd>`);
        const w = warlordFighting(run, n.id);
        if (w && w.stronghold === n.id) {
          rows.push(
            `<dt>Stronghold</dt><dd>${strongholdText(Math.round(STRONGHOLD_WEIGHT.rare), esc(TRAITS[w.trait].trophy.text))}</dd>`,
          );
        }
      }
      if (n.reward) {
        const rescue = n.rescue === undefined ? '' : rescueText(n.rescue, run.broods.length >= MAX_ROSTER);
        rows.push(`<dt>Reward</dt><dd>+${n.reward}+ biomass${rescue}</dd>`);
      }
      if (n.checkpoint) rows.push(`<dt>Checkpoint</dt><dd>${checkpointText(!!run.checkpointUsed)}</dd>`);
    }
    const status = nodeStatus(run, n.id);
    const act = nodeActions(run, n.id);
    const verb = act.verb;
    panel.classList.remove('wide');
    // Head, body, foot (#272): what this node means for you up top, the buttons always in reach, the details scroll between.
    panel.innerHTML = `
      <div class="nc-head">
        <button class="icon close" data-a="close" aria-label="Close">✕</button>
        <h3 class="with-sigil"><span class="sigil-slot"></span>${fortress ? 'Stronghold' : KIND_LABEL[n.kind]}</h3>
        ${status ? `<p class="hint nc-status">${status}</p>` : ''}
      </div>
      <div class="nc-body">
        <p>${winText(n.kind, fortress)}</p>
        ${rows.length ? `<dl>${rows.join('')}</dl>` : ''}
      </div>
      ${verb || act.retry || act.camp ? `<div class="nc-foot">
        ${verb ? `<button class="primary" data-a="go">${verb}</button>` : ''}
        ${act.retry ? `<button class="primary" data-a="retry" ${act.retry.can ? '' : 'disabled'}>Fight again · ${act.retry.cost} biomass</button>` : ''}
        ${act.camp ? '<button class="primary" data-a="camp">Open camp</button>' : ''}
      </div>` : ''}`;
    requestAnimationFrame(() => sheet.fit(n.y));
    mountCreatures(panel, foes.map((r) => r.creature), 40);
    panel.querySelector('.sigil-slot')?.append(sigilCanvas(run, n, 36, FACTION_HEX[run.color]));
    // The battle's actual map: you in your colour, the rivals in theirs.
    panel.querySelector('.battle-map-slot')?.prepend(battleMapCanvas(run, n, 210, FACTION_HEX[run.color]));
    // A closer look (#249): the map large, and a card for each rival.
    // Back from a rival's card goes where it was opened from.
    const bigMap = () => showBigMap(panel, run, n, foes, FACTION_HEX[run.color], { back: preview, close, rival: (i) => showRival(panel, run, n, foes, i, { back: bigMap, close }) });
    panel.querySelector('[data-a=bigmap]')?.addEventListener('click', () => {
      sfx.mapHover();
      bigMap();
    });
    onRival(panel, (i) => {
      sfx.mapHover();
      showRival(panel, run, n, foes, i, { back: preview, close });
    });
    panel.querySelector('[data-a=close]')!.addEventListener('click', close);
    panel.querySelector('[data-a=camp]')?.addEventListener('click', () => camp());
    panel.querySelector('[data-a=retry]')?.addEventListener('click', () => choose(n));
    panel.querySelector('[data-a=go]')?.addEventListener('click', () => {
      if (verb === 'Fight') return choose(n);
      march(n, []);
    });
  };
  preview();

  /** Before a battle: pick who fights (#295, src/ui/broodpick.ts). */
  const choose = (n: RunNode) =>
    broodPick(panel, run, n, sfx, {
      back: preview,
      close,
      fight: (picked) => march(n, picked),
      healed: () => {
        h.save();
        showStats();
      },
    });

  const dpr = renderScale;
  const local = (e: { clientX: number; clientY: number }) => {
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * dpr(), y: (e.clientY - r.top) * dpr() };
  };
  const known = revealed(run);
  const pick = (e: PointerEvent): number | null => {
    const p = local(e);
    let best: number | null = null, bestD = (30 * dpr()) ** 2;
    const here = run.nodes[run.at];
    const off = 12 * CAMP_AT * dpr();
    if ((view.ox + here.x * view.s + off - p.x) ** 2 + (view.oy + here.y * view.s - off - p.y) ** 2 < (16 * dpr()) ** 2) return run.at;
    for (const n of run.nodes) {
      if (!known.has(n.id)) continue;
      const d = (view.ox + n.x * view.s - p.x) ** 2 + (view.oy + n.y * view.s - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };

  // Camera: one finger or the mouse drags the map, a tap selects, the wheel
  // or a pinch zooms. Starts zoomed in on the swarm.
  let cam: Cam | null = null;
  const zoomAt = (px: number, py: number, factor: number) => {
    // A view with no scale (#304) has no map point under the pointer.
    if (!cam || view.s <= 0) return;
    // Keep the map point under (px, py) where it is.
    const mx = (px - view.ox) / view.s, my = (py - view.oy) / view.s;
    cam.zoom *= factor;
    const v = camView(c.width, c.height, cam, sheet.pad(), homePoint(run));
    if (v.s <= 0) return;
    cam.cx += mx - (px - v.ox) / v.s;
    cam.cy += my - (py - v.oy) / v.s;
  };
  const pointers = new Map<number, { x: number; y: number }>();
  /** Input since the last drawn frame (a wheel zoom, a new hover): draw the next frame, idle or not (#386). */
  let poked = false;
  let dragged = false;
  let downAt = { x: 0, y: 0 };
  let pinch = 0;
  c.addEventListener('pointerdown', (e) => {
    c.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      dragged = false;
      downAt = local(e);
    } else {
      dragged = true;
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  c.addEventListener('pointermove', (e) => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType !== 'mouse') return;
      const n = pick(e);
      if (n !== hover) poked = true;
      if (n !== hover && n !== null) sfx.mapHover();
      hover = n;
      c.style.cursor = n !== null ? 'pointer' : 'grab';
      return;
    }
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch);
      pinch = d;
      return;
    }
    if (!dragged && Math.hypot(p.x - downAt.x, p.y - downAt.y) < 8 * dpr()) return;
    dragged = true;
    c.style.cursor = 'grabbing';
    if (cam) {
      cam.cx -= (p.x - prev.x) / view.s;
      cam.cy -= (p.y - prev.y) / view.s;
    }
  });
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0) return;
    c.style.cursor = '';
    pinch = 0;
    if (dragged) return;
    if (gate.moving) return;
    const n = pick(e);
    if (n !== null && n === run.at && run.status === 'active') return camp();
    if (n === null || n === selected) return;
    selected = n;
    sfx.mapSelect();
    preview();
  };
  c.addEventListener('pointerup', up);
  c.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  });
  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      poked = true;
      const p = local(e);
      zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );

  // ---- the tour (#217) and How to play ----
  let marks: TourMark[] = [];
  /** What the map shows: what you know, plus the tour's peeks; a new set only when they change (#386). */
  let shown: ReadonlySet<number> = known;
  /** a camera flight: from, to, start time (ms) */
  let fly: { from: Cam; to: Cam; t0: number } | null = null;
  const FLY = 700;
  const wrap = m.querySelector('.map-wrap') as HTMLElement;
  const camFor = (f: TourFocus): Cam => {
    const cw = c.clientWidth * dpr(), ch = c.clientHeight * dpr();
    return { cx: f.x, cy: f.y, zoom: f.span === null ? 1 : spanZoom(f.span, cw, ch) };
  };
  let active: Tour | null = null;
  const startTour = (kind: TourKind = 'map') => {
    if (active || gate.moving || run.status !== 'active') return;
    close();
    closeCamp();
    hover = null;
    c.style.cursor = '';
    m.classList.add('touring');
    active = mountTour(wrap, stepsFor(kind, run), run, {
      focus: (f) => {
        if (!cam) return;
        fly = { from: { ...cam }, to: camFor(f), t0: performance.now() };
      },
      mark: (ms) => (marks = ms),
      peek: (ids) => (shown = ids.length ? new Set([...known, ...ids]) : known),
      select: (id) => {
        if (id === null) return close();
        selected = id;
        preview();
      },
      camp: (tab: TourCamp | null) => (tab ? camp(tab, true) : closeCamp()),
      pulse: (sel) => {
        m.querySelectorAll('.coach-pulse').forEach((e) => e.classList.remove('coach-pulse'));
        if (sel) m.querySelector(sel)?.classList.add('coach-pulse');
      },
      sound: () => sfx.mapHover(),
      end: () => {
        active = null;
        marks = [];
        shown = known;
        m.classList.remove('touring');
        close();
        closeCamp();
        // homeCam needs both sizes for its zoom (#304).
        if (cam && c.clientWidth > 0 && c.clientHeight > 0) fly = { from: { ...cam }, to: homeCam(run, c.clientWidth * dpr(), c.clientHeight * dpr()), t0: performance.now() };
        h.toured?.(kind);
      },
    });
  };
  howto.addEventListener('click', () => {
    if (active || gate.moving) return;
    close();
    closeCamp();
    const card = runHowTo({
      color: FACTION_HEX[run.color],
      back: () => card.remove(),
      replay: () => {
        card.remove();
        startTour('map');
      },
    });
    card.classList.add('in-map');
    wrap.append(card);
  });
  /** Rings around what the tour step is about, over the map. */
  const drawMarks = (time: number) => {
    if (!marks.length) return;
    const g = c.getContext('2d')!;
    const u = dpr();
    const k = 0.5 + 0.5 * Math.sin(time * 4);
    g.save();
    g.strokeStyle = '#ffffff';
    for (const mk of marks) {
      const x = view.ox + mk.x * view.s, y = view.oy + mk.y * view.s;
      g.globalAlpha = 0.55 + 0.45 * k;
      g.lineWidth = 2.5 * u;
      g.beginPath();
      g.arc(x, y, mk.r * u * (1 + 0.12 * k), 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 0.25 * (1 - k);
      g.lineWidth = 1.5 * u;
      g.beginPath();
      g.arc(x, y, mk.r * u * (1.25 + 0.35 * k), 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  };

  // The Bloom's advance plays when the map opens after a turn.
  const ANIM = 1.4;
  let advanceSounded = !intro || intro.from === run.bloom.time;
  const pace = new FramePace();
  let disposed = false;
  // Replaced by another screen (#386): a tour still running lets go of its keys now, not on the
  // next keypress (#317), and the sheet stops observing. This doesn't wait on a frame, which a hidden tab never runs.
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    active?.drop();
    active = null;
    sheet.dispose();
  };
  onDispose(m, dispose);
  const frame = () => {
    if (disposed) return;
    const now = performance.now();
    if (!m.isConnected) {
      // Never attached: nothing replaces it, so let go here.
      if (now - t0 > 3000) return dispose();
      requestAnimationFrame(frame);
      return;
    }
    const time = (now - t0) / 1000;
    // The turn's animation starts once the screen has faded in (#299); with reduced motion it shows its end.
    const it = still ? Infinity : time - (intro?.delay ?? 0);
    const busy = poked || pointers.size > 0 || !!fly || gate.moving || !!active || !!tour || (!!intro && it < ANIM * 1.5);
    if (!pace.due(now, busy)) {
      requestAnimationFrame(frame);
      return;
    }
    poked = false;
    const k = intro ? Math.max(0, Math.min(1, it / ANIM)) : 1;
    const ease = k * k * (3 - 2 * k);
    const bloomT = intro ? intro.from + (run.bloom.time - intro.from) * ease : run.bloom.time;
    const freshT = intro ? Math.max(0, Math.min(1, (it - ANIM * 0.5) / ANIM)) : 1;
    if (!advanceSounded && it >= 0) {
      advanceSounded = true;
      sfx.bloomAdvance();
    }
    if (!swallowSounded && freshT > 0 && fresh.size) {
      swallowSounded = true;
      [...fresh].forEach((_, i) => sfx.swallow(i));
    }
    // Both sizes: a zero height gives no zoom to start from (#304).
    if (!cam && c.clientWidth > 0 && c.clientHeight > 0) {
      cam = homeCam(run, c.clientWidth * dpr(), c.clientHeight * dpr());
    }
    // After a battle, the reminder waits for the Bloom's advance to finish playing.
    if (tour && cam && it >= (intro ? ANIM * 1.5 : 0)) {
      startTour(tour);
      tour = null;
    }
    if (fly && cam) {
      const t = still ? 1 : Math.min(1, (performance.now() - fly.t0) / FLY);
      const e = t * t * (3 - 2 * t);
      // Zoom moves in log space, so zooming in and out feel alike.
      cam.cx = fly.from.cx + (fly.to.cx - fly.from.cx) * e;
      cam.cy = fly.from.cy + (fly.to.cy - fly.from.cy) * e;
      cam.zoom = fly.from.zoom * Math.pow(fly.to.zoom / fly.from.zoom, e);
      if (t >= 1) fly = null;
    }
    fx.tick(time);
    // A burst of spores as each swallowed node goes under.
    if (!fx.burstDone && freshT >= 1 && fresh.size && !still) {
      fx.burstDone = true;
      for (const id of fresh) fx.spores.burst(run.nodes[id].x, run.nodes[id].y, 36);
    }
    // Hidden or not laid out yet: nothing to draw (and a zero-size view would break the fog).
    if (c.clientWidth > 0 && c.clientHeight > 0) {
      view = drawMap(c, run, { bloomT, selected, hover, time, fresh, freshT, cam: cam ?? undefined, fx, ghost: k >= 1 && !gate.moving, fog, known: shown, pad: sheet.pad() });
      drawMarks(time);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return m;
}
