/** Battle-map pictures for the run map's cards and previews: the map, its finale marks and a player's home. */

import { nodeSetup } from '../../../campaign/battle';
import type { RunNode, RunState } from '../../../campaign/run';
import { FACTION_HEX } from '../../../content/factions';
import { generateMap, type MapSpec } from '../../../sim/mapgen';
import { createWorld, mapParamsOf } from '../../../sim/setup';
import { ROCK_RES, rockGrid } from '../../../sim/terrain';
import { CARD_MAPS, HEARTS, artFor } from './art';
import { BLOOM } from './bloom';

const ROCK = [70, 85, 150];

/** What a battle has beyond its map spec (#249): the finale's heart and the Bloom nests that ward it. */
export interface BattleMarks {
  heart?: { x: number; y: number };
  wards?: { x: number; y: number }[];
}

/** A player's home on a battle map: their capital (or first nest), or null if they start with none. */
export function homeOf(m: MapSpec, player: number): { x: number; y: number } | null {
  return m.nests.find((n) => n.player === player && n.capital !== false) ?? m.nests.find((n) => n.player === player) ?? null;
}

/** A small star (#249): the heart on the battle map. */
function star(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 - Math.PI / 2, rr = k % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

/**
 * A top-down picture of a battle map at scale `s` from (ox, oy): cave rock,
 * walls, nebula and rift fields (with `detail`), crystals, and the nests in
 * their owners' colours (your start in yours, rivals' in theirs).
 */
export function drawBattleMap(
  g: CanvasRenderingContext2D,
  m: MapSpec,
  colorOf: (player: number) => string,
  ox: number,
  oy: number,
  s: number,
  detail: boolean,
  marks: BattleMarks = {},
): void {
  const X = (x: number) => ox + x * s, Y = (y: number) => oy + y * s;
  const capsule = (c: { x1: number; y1: number; x2: number; y2: number; r: number }, ctx: CanvasRenderingContext2D) => {
    ctx.lineWidth = Math.max(1, c.r * 2 * s);
    ctx.beginPath();
    ctx.moveTo(X(c.x1), Y(c.y1));
    ctx.lineTo(X(c.x2), Y(c.y2));
    ctx.stroke();
  };
  g.lineCap = 'round';
  const cave = m.terrain.cave;
  if (cave) {
    // The rock as the game has it: its distance grid, one pixel a cell,
    // scaled up. Drawn solid, then laid on see-through.
    const grid = rockGrid(cave, m.width, m.height);
    const cells = document.createElement('canvas');
    cells.width = grid.cols;
    cells.height = grid.rows;
    const c = cells.getContext('2d')!;
    const img = c.createImageData(grid.cols, grid.rows);
    for (let k = 0; k < grid.d.length; k++) {
      if (grid.d[k] > 0) continue;
      img.data[k * 4] = ROCK[0];
      img.data[k * 4 + 1] = ROCK[1];
      img.data[k * 4 + 2] = ROCK[2];
      img.data[k * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    g.globalAlpha = 0.55;
    g.imageSmoothingEnabled = true;
    // Drawn large (#249), one cell a pixel shows as blocks: soften it.
    const cell = ROCK_RES * s;
    if (cell > 4) g.filter = `blur(${(cell * 0.4).toFixed(1)}px)`;
    // Grid point k sits at k * ROCK_RES: centre each pixel on its point.
    g.drawImage(cells, X(-ROCK_RES / 2), Y(-ROCK_RES / 2), grid.cols * ROCK_RES * s, grid.rows * ROCK_RES * s);
    g.filter = 'none';
    g.globalAlpha = 1;
  }
  if (detail) {
    // Each kind on its own layer, drawn solid then laid on see-through, so
    // overlapping pieces (a rift sea, #98) don't stack into stripes.
    for (const [kind, color] of [['nebula', 'rgb(150, 90, 220)'], ['rift', 'rgb(255, 70, 70)']] as const) {
      const layer = document.createElement('canvas');
      layer.width = g.canvas.width;
      layer.height = g.canvas.height;
      const l = layer.getContext('2d')!;
      l.lineCap = 'round';
      l.fillStyle = l.strokeStyle = color;
      for (const f of m.terrain.fields) if (f.kind === kind) capsule(f, l);
      g.globalAlpha = 0.35;
      g.drawImage(layer, 0, 0);
      g.globalAlpha = 1;
    }
    g.fillStyle = 'rgba(120, 230, 255, 0.7)';
    for (const c of m.terrain.crystals) {
      g.beginPath();
      g.arc(X(c.x), Y(c.y), Math.max(1, c.r * s), 0, Math.PI * 2);
      g.fill();
    }
  }
  if (m.terrain.walls.length) {
    // Walls the same way: a river's or a ring's overlap too.
    const layer = document.createElement('canvas');
    layer.width = g.canvas.width;
    layer.height = g.canvas.height;
    const l = layer.getContext('2d')!;
    l.lineCap = 'round';
    l.strokeStyle = 'rgb(150, 170, 255)';
    for (const w of m.terrain.walls) capsule(w, l);
    g.globalAlpha = 0.5;
    g.drawImage(layer, 0, 0);
    g.globalAlpha = 1;
  }
  const unit = Math.max(m.width, m.height) * s;
  for (const nest of m.nests) {
    g.fillStyle = colorOf(nest.player);
    g.globalAlpha = nest.player < 0 ? 0.65 : 1;
    g.beginPath();
    g.arc(X(nest.x), Y(nest.y), Math.max(1.2, unit * (nest.player < 0 ? 0.012 + 0.003 * nest.level : 0.022)), 0, Math.PI * 2);
    g.fill();
    if (nest.player >= 0 && detail) {
      g.strokeStyle = colorOf(nest.player);
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(X(nest.x), Y(nest.y), unit * 0.04, 0, Math.PI * 2);
      g.stroke();
    }
    // Key nests (#87): a gold ring, so the card shows what Domination is fought over.
    if (nest.key) {
      g.globalAlpha = 1;
      g.strokeStyle = 'rgb(242, 196, 92)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(X(nest.x), Y(nest.y), Math.max(3, unit * 0.03), 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  if (!detail) return;
  // The citadel (#249): a white ring round the fortress's capital, so it reads as more than a nest.
  if (m.fortress) {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.arc(X(m.fortress.x), Y(m.fortress.y), Math.max(5, unit * 0.06), 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
  // The finale's heart in the Bloom's colour, and its ward nests ringed.
  g.strokeStyle = g.fillStyle = BLOOM;
  g.lineWidth = 2;
  for (const w of marks.wards ?? []) {
    g.beginPath();
    g.arc(X(w.x), Y(w.y), Math.max(4, unit * 0.035), 0, Math.PI * 2);
    g.stroke();
  }
  if (marks.heart) {
    star(g, X(marks.heart.x), Y(marks.heart.y), Math.max(6, unit * 0.045));
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.stroke();
  }
}

/**
 * The finale's heart and ward nests (#249). They're placed when the world is
 * built (initHeart), so build it once here: deterministic, cached per node
 * seed and Bloom strength. Empty for any other battle.
 */
export function battleMarks(run: RunState, n: RunNode): BattleMarks {
  if (n.kind !== 'finale') return {};
  const setup = nodeSetup(run, n.id);
  const key = `${n.seed}:${setup.heart?.strength ?? 0}`;
  let mk = HEARTS.get(key);
  if (!mk) {
    const w = createWorld(setup);
    const h = w.heart;
    mk = h ? { heart: { x: h.x, y: h.y }, wards: h.nests.map((id) => ({ x: w.nests[id].x, y: w.nests[id].y })) } : {};
    HEARTS.set(key, mk);
  }
  return mk;
}

/** A node's battle map as the card shows it (cached): the seed alone decides its shape (#98). */
export function cardMap(run: RunState, n: RunNode): MapSpec {
  const key = `${n.seed}`;
  let m = CARD_MAPS.get(key);
  if (!m) {
    m = generateMap(mapParamsOf(nodeSetup(run, n.id)));
    CARD_MAPS.set(key, m);
  }
  return m;
}

/** A larger picture of a node's battle map for its card, `px` CSS pixels on its long side. */
export function battleMapCanvas(run: RunState, n: RunNode, px: number, me: string): HTMLCanvasElement {
  const m = cardMap(run, n);
  const rivals = artFor(run, n).rivals;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const long = Math.max(m.width, m.height);
  const w = Math.round((px * m.width) / long), h = Math.round((px * m.height) / long);
  const cv = document.createElement('canvas');
  cv.className = 'battle-map';
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const g = cv.getContext('2d');
  if (g) {
    g.fillStyle = '#0a0d1c';
    g.fillRect(0, 0, cv.width, cv.height);
    drawBattleMap(g, m, (p) => (p === 0 ? me : p > 0 ? FACTION_HEX[rivals[p - 1]] ?? '#e6eaff' : '#e6eaff'), 0, 0, cv.width / m.width, true, battleMarks(run, n));
  }
  return cv;
}
