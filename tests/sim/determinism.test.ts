import { describe, expect, it } from 'vitest';
import { datan2, dexp, dlog, dpow } from '../../src/sim/mathx';

/** Math functions whose results may differ in the last bit between JS engines. */
const INEXACT = /Math\.(hypot|pow|exp|expm1|log|log1p|log2|log10|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|cbrt)\b/;
/** `**` is only trusted for squaring (engines special-case integer exponents) */
const POW_OP = /\*\*\s*(?!2\b)[\w(]/;

/** Wall-clock, environment and unseeded random reads (#318): the sim uses rng.ts and the tick. */
const ENV = /\bMath\.random\b|\bperformance\.now\b|\b(Date|Intl|document|window|self|globalThis|navigator|location|localStorage|process|crypto|setTimeout|setInterval|requestAnimationFrame)\b|\.toLocale\w*\(/;

/**
 * A source with comments blanked (`code`) and with strings blanked too
 * (`bare`), line breaks kept, so strings can't hide code from a comment
 * strip or the other way round. Template strings' `${…}` stay code.
 */
function scrub(src: string): { code: string; bare: string } {
  let code = '', bare = '';
  const blank = (c: string) => (c === '\n' ? c : ' ');
  const stack: string[] = []; // open template strings, and the `${` braces inside them
  let i = 0;
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    const inTpl = stack[stack.length - 1] === '`';
    if (inTpl) {
      if (c === '\\') { code += src.slice(i, i + 2); bare += '  '; i += 2; continue; }
      if (c === '`') { stack.pop(); code += c; bare += c; i++; continue; }
      if (two === '${') { stack.push('{'); code += two; bare += two; i += 2; continue; }
      code += c; bare += blank(c); i++; continue;
    }
    if (two === '//') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; const s = src.slice(i, end).replace(/./g, ' '); code += s; bare += s; i = end; continue; }
    if (two === '/*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; const s = src.slice(i, end).replace(/[^\n]/g, ' '); code += s; bare += s; i = end; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      const s = src.slice(i, j + 1);
      code += s; bare += c + s.slice(1, -1).replace(/[^\n]/g, ' ') + (s.length > 1 ? s[s.length - 1] : ''); i = j + 1; continue;
    }
    if (c === '`') stack.push('`');
    else if (c === '{' && stack.length) stack.push('{');
    else if (c === '}' && stack[stack.length - 1] === '{') stack.pop();
    code += c; bare += c; i++;
  }
  return { code, bare };
}

const SOURCES = import.meta.glob<string>('../../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true });

describe('determinism (#26)', () => {
  it('the sim uses no engine-dependent Math outside mathx.ts', () => {
    const bad: string[] = [];
    expect(Object.keys(SOURCES).length).toBeGreaterThan(10);
    for (const [f, src] of Object.entries(SOURCES)) {
      if (f.endsWith('mathx.ts')) continue;
      src
        .split('\n')
        .forEach((line, i) => {
          const code = line.replace(/\/\/.*$/, '').replace(/^\s*\/?\*.*$/, '');
          if (INEXACT.test(code) || POW_OP.test(code)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(bad).toEqual([]);
  });

  it('the sim reads no clock, environment or Math.random, and imports only src/sim/ (#318)', () => {
    const bad: string[] = [];
    for (const [f, src] of Object.entries(SOURCES)) {
      const { code, bare } = scrub(src);
      const lines = src.split('\n');
      bare.split('\n').forEach((line, i) => {
        if (ENV.test(line)) bad.push(`${f}:${i + 1}: ${lines[i].trim()}`);
      });
      // static, re-export and dynamic imports alike
      for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        const dir = f.slice(0, f.lastIndexOf('/') + 1);
        const path = spec.startsWith('.') ? new URL(spec, `file:///x/tests/sim/${dir}`).pathname.replace(/^\/x\//, '') : spec;
        if (!path.startsWith('src/sim/')) bad.push(`${f}: imports ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('the lint above catches what it bans', () => {
    // Guards the regexes themselves: each of these must be reported.
    for (const line of ['const r = Math.random();', 'let t = Date.now()', 'const d = Date()', 'performance.now()', 'document.body', 'if (window.x)', 'crypto.getRandomValues(b)', 'n.toLocaleString()']) expect(ENV.test(line), line).toBe(true);
    for (const line of ['w.rng.next()', 'const windowed = 1', 'w.documented', 'nowTick', 'updated']) expect(ENV.test(line), line).toBe(false);
    // Strings and comments can't hide code from it, and are not code themselves.
    const { code, bare } = scrub("const s = 'a//b'; const t = performance.now(); /* x */ f(`${Date()}`) // window\nconst g = '/*'; Date.now(); // */\nimport { a } from '../game/b';");
    const lines = bare.split('\n');
    expect(ENV.test(lines[0]) && lines[0].includes('performance.now()') && lines[0].includes('Date()') && !lines[0].includes('window')).toBe(true);
    expect(lines[1]).toContain('Date.now()');
    expect(code).toContain("'../game/b'");
  });

  it('dlog / dexp / dpow match Math to ~1e-14', () => {
    for (const x of [1e-9, 0.001, 0.37, 1, 1.5, 2, 3, 7.25, 1000, 123456.789]) {
      expect(Math.abs(dlog(x) - Math.log(x))).toBeLessThan(1e-13 * Math.max(1, Math.abs(Math.log(x))));
    }
    for (const x of [-30, -5, -0.3, 0, 0.5, 1, 4.2, 20, 300]) {
      expect(Math.abs(dexp(x) / Math.exp(x) - 1)).toBeLessThan(1e-14);
    }
    for (let k = 1; k <= 40; k++) {
      for (const e of [-0.5, -0.35, -0.2, -0.05, 0, 0.3]) {
        expect(Math.abs(dpow(k, e) / Math.pow(k, e) - 1)).toBeLessThan(1e-13);
      }
    }
  });

  it('datan2 matches Math.atan2 to ~1e-13 in every quadrant (#114)', () => {
    for (let k = 0; k < 360; k++) {
      const a = (k / 360) * 2 * Math.PI - Math.PI + 0.001;
      for (const r of [0.01, 1, 250]) {
        const x = r * Math.cos(a), y = r * Math.sin(a);
        expect(Math.abs(datan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-13);
      }
    }
    expect(datan2(0, 0)).toBe(0);
    expect(datan2(0, -1)).toBeCloseTo(Math.PI, 13);
  });
});
