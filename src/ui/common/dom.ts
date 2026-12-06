/** Small DOM helpers shared by the UI screens. */

/** One element built from an HTML string. */
export function el(html: string): HTMLDivElement {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLDivElement;
}

/** Text made safe to put in HTML (player-typed seeds and names). */
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const DISPOSERS = new WeakMap<object, (() => void)[]>();

/** Run `fn` when `node` is disposed: its screen is replaced (#386). Unlike a check in a frame loop, this also happens in a hidden tab. */
export function onDispose(node: object, fn: () => void): void {
  const list = DISPOSERS.get(node);
  if (list) list.push(fn);
  else DISPOSERS.set(node, [fn]);
}

/** Run what `onDispose` registered for `node`, once. */
export function disposeNode(node: object): void {
  const list = DISPOSERS.get(node);
  if (!list) return;
  DISPOSERS.delete(node);
  for (const fn of list) fn();
}
