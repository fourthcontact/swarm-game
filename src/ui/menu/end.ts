import { MATCH_HEX, nameOf, namedYou } from '../../render/palette';
import type { World } from '../../sim/world';
import { NEUTRAL } from '../../sim/constants';
import { formatTime } from '../common/format';
import { el, esc } from '../common/dom';

export function endScreen(
  w: World,
  human: number,
  victory: boolean,
  h: { rematch: () => void; newMap: () => void; quit: () => void },
  /** a networked match (#162): players' names (typed ones too, #405: escaped here), and its own buttons in place of rematch / new map / menu */
  net?: { names: Record<number, string>; buttons: { label: string; primary?: boolean; on: () => void }[]; note?: string; wait?: boolean },
): HTMLDivElement {
  const nameFor = (id: number) => esc(net?.names[id] ?? nameOf(id));
  const rows = w.factions
    .filter((f) => f.active && f.id !== NEUTRAL)
    .map(
      (f) => `<tr class="${f.id === human ? 'me' : ''}${f.eliminated ? ' dead' : ''}">
        <td><i style="background:${MATCH_HEX[f.id]}"></i>${nameFor(f.id)}${f.id === human && !namedYou() ? ' (you)' : ''}</td>
        <td>${f.stats.spawned}</td><td>${f.stats.kills}</td><td>${f.stats.lost}</td><td>${f.stats.captured}</td><td>${f.stats.peak}</td>
        <td>${f.eliminated ? formatTime(f.eliminatedTick) + (f.resigned ? ' (resigned)' : '') : '—'}</td></tr>`,
    )
    .join('');
  const m = el(`
    <div class="screen modal dim">
      <div class="card wide end ${victory ? 'win' : 'lose'}">
        <h1 class="result">${victory ? 'Victory' : 'Defeat'}</h1>
        <p class="sub">${how(w, human)} · match time ${formatTime(w.tick)}</p>
        <canvas class="chart"></canvas>
        <table class="stats">
          <thead><tr><th></th><th>Spawned</th><th>Kills</th><th>Lost</th><th>Captures</th><th>Peak</th><th>Out at</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="row end">
          <button data-a="quit">Menu</button>
          <button data-a="newmap">New map</button>
          <button class="primary" data-a="rematch">Rematch</button>
        </div>
      </div>
    </div>`);
  if (net) endButtons(m, net);
  else {
    m.querySelector('[data-a=rematch]')!.addEventListener('click', h.rematch);
    m.querySelector('[data-a=newmap]')!.addEventListener('click', h.newMap);
    m.querySelector('[data-a=quit]')!.addEventListener('click', h.quit);
  }
  requestAnimationFrame(() => drawChart(m.querySelector('.chart') as HTMLCanvasElement, w));
  return m;
}

/** A networked end screen's buttons and note (#233: again when hosting moves, the rest of the screen left as it is). */
export function endButtons(m: HTMLElement, net: { buttons: { label: string; primary?: boolean; on: () => void }[]; note?: string; wait?: boolean }): void {
  const row = m.querySelector('.row.end')!;
  // a guest waiting on the host gets a spinner (#292), so the screen doesn't look stuck
  row.innerHTML = net.note ? `<span class="hint${net.wait ? ' wait' : ''}">${net.wait ? '<i class="spin small" aria-hidden="true"></i>' : ''}${net.note}</span>` : '';
  for (const b of net.buttons) {
    const btn = document.createElement('button');
    btn.textContent = b.label;
    if (b.primary) btn.className = 'primary';
    btn.addEventListener('click', b.on);
    row.appendChild(btn);
  }
}

/** The losing player who went out last. */
const lastOut = (w: World) =>
  w.factions.filter((f) => f.active && f.id !== NEUTRAL && f.team !== w.winnerTeam && f.eliminated).sort((a, b) => b.eliminatedTick - a.eliminatedTick)[0];

/** "You won by domination", "Magenta won by elimination", ... */
export function how(w: World, human: number): string {
  if (w.winReason === 'fallen') {
    const ds = w.siege?.defenders ?? [];
    if (ds.length <= 1) return 'The line broke: <b>your capital fell</b>';
    return `The line broke: <b>${ds.every((d) => d.lostAt >= 0) ? 'every capital fell' : 'a capital fell'}</b>`;
  }
  // Resignation (#291): a resigner's own team never wins, so say what they did.
  if (w.factions[human]?.resigned) return 'You <b>resigned</b>';
  if (w.winnerTeam < 0 || !w.winReason) return w.factions[human]?.eliminated ? 'You were eliminated' : 'Match over';
  const mine = w.winnerTeam === w.teamOf[human];
  const face = w.factions.find((f) => f.active && f.id !== NEUTRAL && f.team === w.winnerTeam && !f.eliminated) ?? w.factions.find((f) => f.team === w.winnerTeam);
  const who = mine ? (w.factions.filter((f) => f.active && f.team === w.winnerTeam).length > 1 ? 'Your team' : 'You') : face ? nameOf(face.id) : 'A rival';
  if (w.winReason === 'heart') return `${who} destroyed <b>the Bloom's heart</b>`;
  if (w.winReason === 'citadel') return `${who} took <b>the citadel</b>`;
  if (w.winReason === 'held') return `${who} <b>held the line</b>`;
  if (w.winReason === 'resign') return `${who} won when the last player <b>resigned</b>`;
  // the last rivals gave up (bots at the slower pace)
  if (w.winReason === 'elimination' && lastOut(w)?.resigned) return `${who} won when the last rival <b>resigned</b>`;
  return `${who} won by <b>${w.winReason}</b>`;
}

/** Army size over time per faction. */
function drawChart(c: HTMLCanvasElement, w: World): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = c.clientWidth, H = c.clientHeight;
  c.width = W * dpr;
  c.height = H * dpr;
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);
  const series = w.factions.filter((f) => f.active && f.id !== NEUTRAL).map((f) => ({ f: f.id, h: w.history[f.id] }));
  // Loops, not Math.max(...spread): a long history would overflow the call's arguments (#317).
  let len = 2, max = 10;
  for (const s of series) {
    len = Math.max(len, s.h.length);
    for (const v of s.h) max = Math.max(max, v);
  }
  g.strokeStyle = 'rgba(120,140,200,0.15)';
  g.lineWidth = 1;
  for (let k = 1; k < 4; k++) {
    const y = (H * k) / 4;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  for (const s of series) {
    g.strokeStyle = MATCH_HEX[s.f];
    g.lineWidth = 2;
    g.shadowColor = MATCH_HEX[s.f];
    g.shadowBlur = 8;
    g.beginPath();
    s.h.forEach((v, i) => {
      const x = (i / (len - 1)) * W;
      const y = H - (v / max) * (H - 6) - 3;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
  }
}
