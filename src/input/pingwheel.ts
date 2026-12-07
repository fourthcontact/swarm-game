/**
 * The flag wheel (#402): hold Alt and drag (desktop) or long-press (touch)
 * on the map, slide toward a flag and let go. Letting go in the middle sends
 * a plain ping. The wheel names the flag under the pointer, nothing else.
 */
import { PING_KINDS } from '../sim/pings';
import { pingIcon, PING_CSS, WHEEL } from '../ui/common/pingicons';
import '../ui/hud/pings.css';

/** CSS px from the middle where a drag still means "no flag". */
export const WHEEL_DEAD = 22;
/** CSS px from the middle to each flag's icon. */
const WHEEL_R = 62;
/** CSS px the wheel's middle keeps from the screen's edges (its reach, scaled up on touch). */
const WHEEL_EDGE = 116;

const NAMES: Record<(typeof PING_KINDS)[number], string> = { ping: 'Ping', help: 'Help', attack: 'Attack', defend: 'Defend', going: 'Going', danger: 'Danger' };

/** The kind a drag of (dx, dy) CSS px from the middle picks: a WHEEL sector, or 0 (plain ping) inside the dead zone. */
export function wheelPick(dx: number, dy: number, dead = WHEEL_DEAD): number {
  if (dx * dx + dy * dy < dead * dead) return 0;
  const step = (Math.PI * 2) / WHEEL.length;
  // clockwise from straight up
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += Math.PI * 2;
  return WHEEL[Math.round(a / step) % WHEEL.length];
}

export class PingWheel {
  private readonly el: HTMLDivElement;
  private readonly label: HTMLSpanElement;
  private readonly items = new Map<number, HTMLElement>();
  private x = 0;
  private y = 0;
  /** the kind the pointer is on */
  pick = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'ping-wheel';
    const step = (Math.PI * 2) / WHEEL.length;
    this.el.innerHTML =
      WHEEL.map((k, i) => {
        const a = i * step;
        const x = Math.sin(a) * WHEEL_R, y = -Math.cos(a) * WHEEL_R;
        return `<b data-k="${k}" style="--c:${PING_CSS[k]};transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)">${pingIcon(k)}</b>`;
      }).join('') + `<b data-k="0" class="mid" style="--c:${PING_CSS[0]}">${pingIcon(0)}</b><span class="ping-name"></span>`;
    for (const b of this.el.querySelectorAll<HTMLElement>('b')) this.items.set(Number(b.dataset.k), b);
    this.label = this.el.querySelector('.ping-name')!;
    document.body.appendChild(this.el);
  }

  get open(): boolean {
    return this.el.classList.contains('on');
  }

  /** Show it centred on (x, y) CSS px. */
  show(x: number, y: number): void {
    // Picks go by the direction from where the press began.
    this.x = x;
    this.y = y;
    // Drawn on screen: by an edge it opens a little inward. Left/top, not a
    // transform, since the touch layout scales the wheel about its middle.
    const m = WHEEL_EDGE;
    this.el.style.left = `${Math.min(Math.max(x, m), Math.max(m, innerWidth - m))}px`;
    this.el.style.top = `${Math.min(Math.max(y, m), Math.max(m, innerHeight - m))}px`;
    this.el.classList.add('on');
    this.hover(x, y);
  }

  /** The pointer is at (x, y) CSS px: light the flag it picks. */
  hover(x: number, y: number): number {
    const k = wheelPick(x - this.x, y - this.y);
    if (k !== this.pick || !this.label.textContent) {
      this.items.get(this.pick)?.classList.remove('lit');
      this.items.get(k)?.classList.add('lit');
      this.label.textContent = NAMES[PING_KINDS[k]];
      this.label.style.color = PING_CSS[k];
    }
    this.pick = k;
    return k;
  }

  hide(): void {
    this.el.classList.remove('on');
  }
}
