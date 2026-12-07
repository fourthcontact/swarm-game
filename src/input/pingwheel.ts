/**
 * The flag wheel (#402): hold V and move the mouse (desktop) or long-press (touch)
 * on the map, slide toward a flag and let go. Letting go in the middle sends
 * a plain ping. The wheel names the flag under the pointer, nothing else.
 *
 * Held open (a right-click held down): the wheel stays after the release,
 * a left click on a flag sends it, and any other click only closes it.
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

/** ms V is held before the wheel opens without the mouse moving. A shorter tap is a plain ping. */
export const KEY_HOLD = 200;

/**
 * V held for `ms` with the mouse moved (dx, dy) CSS px since: is it time to
 * open the wheel? A move past half the dead zone opens it at once.
 */
export const keyWheelOpens = (ms: number, dx: number, dy: number): boolean => ms >= KEY_HOLD || Math.hypot(dx, dy) > WHEEL_DEAD * 0.5;

/** ms the right button is held still before the wheel opens and stays open. A shorter right-click is an order. */
export const RIGHT_HOLD = 300;

/** A right button let go (or still down) after `ms`, moved or not: does it open the held wheel? */
export const rightHoldOpens = (ms: number, moved: boolean): boolean => !moved && ms >= RIGHT_HOLD;

/**
 * A click while the wheel is held open: the flag it sends (a kind), or null
 * to only close the wheel. Only a left click on one of the wheel's flags sends.
 */
export const heldPick = (button: number, onFlag: number | null): number | null => (button === 0 && onFlag !== null ? onFlag : null);

export class PingWheel {
  private readonly el: HTMLDivElement;
  private readonly label: HTMLSpanElement;
  private readonly items = new Map<number, HTMLElement>();
  private x = 0;
  private y = 0;
  /** the kind the pointer is on */
  pick = 0;
  /** held open: the flag clicked goes here */
  private onPick: ((k: number) => void) | null = null;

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
    for (const [k, b] of this.items) b.addEventListener('pointerenter', () => this.light(k));
    // the right button that held it open is let go over it
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Held open, a click goes to the wheel first: a flag sends it; anywhere else only closes the wheel.
    window.addEventListener('pointerdown', (e) => this.clickAway(e), true);
  }

  /** held open, waiting for a click */
  get held(): boolean {
    return this.onPick !== null;
  }

  /** Show it at (x, y) CSS px and leave it open: a left click on a flag calls `onPick`. */
  hold(x: number, y: number, onPick: (k: number) => void): void {
    this.show(x, y);
    this.onPick = onPick;
    this.el.classList.add('held');
  }

  private clickAway(e: PointerEvent): void {
    const pick = this.onPick;
    if (!pick) return;
    e.stopPropagation();
    e.preventDefault();
    const b = (e.target as Element | null)?.closest?.('.ping-wheel b') as HTMLElement | null;
    const k = heldPick(e.button, b && this.el.contains(b) ? Number(b.dataset.k) : null);
    this.hide();
    if (k !== null) pick(k);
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
    this.light(wheelPick(x - this.x, y - this.y));
    return this.pick;
  }

  private light(k: number): void {
    if (k !== this.pick || !this.label.textContent) {
      this.items.get(this.pick)?.classList.remove('lit');
      this.items.get(k)?.classList.add('lit');
      this.label.textContent = NAMES[PING_KINDS[k]];
      this.label.style.color = PING_CSS[k];
    }
    this.pick = k;
  }

  hide(): void {
    this.el.classList.remove('on', 'held');
    this.onPick = null;
  }
}
