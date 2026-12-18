/**
 * Change-only DOM writes (#312). The HUD refreshes ten times a second and the
 * siege timeline every frame, and most values don't change between refreshes.
 * Each write still costs the browser style or layout work, so these remember
 * the last value written to each element's slot and skip a write that would
 * change nothing. Every write to a slot must go through them, or the memory
 * goes stale and a later write is skipped wrongly.
 */
const last = new WeakMap<object, Map<string, string>>();

/** Record `v` for this element's slot; true when it differs from the last one. */
function changed(el: object, slot: string, v: string): boolean {
  let m = last.get(el);
  if (!m) last.set(el, (m = new Map()));
  if (m.get(slot) === v) return false;
  m.set(slot, v);
  return true;
}

// Text and HTML both replace the children, so they share one slot.
export function setText(el: { textContent: string | null }, v: string): void {
  if (changed(el, 'content', `t${v}`)) el.textContent = v;
}

export function setHtml(el: { innerHTML: string }, v: string): void {
  if (changed(el, 'content', `h${v}`)) el.innerHTML = v;
}

export function setTitle(el: { title: string }, v: string): void {
  if (changed(el, 'title', v)) el.title = v;
}

/** A style property by its CSS name (`left`, `flex-grow`, `--c`); '' removes it. */
export function setStyle(el: { style: { setProperty(p: string, v: string): void } }, prop: string, v: string): void {
  if (changed(el, prop, v)) el.style.setProperty(prop, v);
}

/** Set a button's disabled state only when it changes. */
export function setDisabled(b: { disabled: boolean }, v: boolean): void {
  if (b.disabled !== v) b.disabled = v;
}
