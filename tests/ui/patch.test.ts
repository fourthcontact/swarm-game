import { describe, expect, it } from 'vitest';
import { setHtml, setStyle, setText, setTitle } from '../../src/ui/common/patch';

/** A stand-in element that counts every write (no DOM in the test runner). */
function fake() {
  const writes: string[] = [];
  const style = new Map<string, string>();
  let content = '', title = '';
  return {
    writes,
    style: {
      setProperty: (p: string, v: string) => (writes.push(`style ${p}=${v}`), style.set(p, v)),
      get: (p: string) => style.get(p),
    },
    get textContent() { return content; },
    set textContent(v: string | null) { writes.push(`text ${v}`); content = v ?? ''; },
    get innerHTML() { return content; },
    set innerHTML(v: string) { writes.push(`html ${v}`); content = v; },
    get title() { return title; },
    set title(v: string) { writes.push(`title ${v}`); title = v; },
  };
}

// #312: the HUD writes ten times a second; an unchanged value must not touch the DOM.
describe('change-only DOM writes (#312)', () => {
  it('skips a write that changes nothing', () => {
    const el = fake();
    setText(el, 'Energy 40');
    setText(el, 'Energy 40');
    setTitle(el, 'a');
    setTitle(el, 'a');
    setStyle(el, 'width', '40%');
    setStyle(el, 'width', '40%');
    expect(el.writes).toEqual(['text Energy 40', 'title a', 'style width=40%']);
  });

  it('writes again when the value changes', () => {
    const el = fake();
    setStyle(el, 'left', '10.0%');
    setStyle(el, 'left', '9.9%');
    setStyle(el, 'left', '10.0%');
    expect(el.writes).toEqual(['style left=10.0%', 'style left=9.9%', 'style left=10.0%']);
    expect(el.style.get('left')).toBe('10.0%');
  });

  it('keeps each style property and each element apart', () => {
    const a = fake(), b = fake();
    setStyle(a, 'width', '1%');
    setStyle(a, 'display', 'none');
    setStyle(b, 'width', '1%');
    expect(a.writes).toEqual(['style width=1%', 'style display=none']);
    expect(b.writes).toEqual(['style width=1%']);
  });

  it('treats text and HTML as one slot, since both replace the children', () => {
    const el = fake();
    setHtml(el, '<b>3</b> dots');
    setText(el, '<b>3</b> dots'); // same string, but as text: must still be written
    setHtml(el, '<b>3</b> dots');
    expect(el.writes).toEqual(['html <b>3</b> dots', 'text <b>3</b> dots', 'html <b>3</b> dots']);
  });

  it('removes a style with an empty value, once', () => {
    const el = fake();
    setStyle(el, 'display', 'none');
    setStyle(el, 'display', '');
    setStyle(el, 'display', '');
    expect(el.writes).toEqual(['style display=none', 'style display=']);
  });
});
