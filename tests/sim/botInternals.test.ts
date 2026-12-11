import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Bot } from '../../src/sim/ai/bot';

// Bot's think-step fields are public since the split (#344), but only
// src/sim/ai/bot/ may touch them: an rng draw or a change to a bot's plans
// anywhere else would change outcomes and break lockstep. The compiler finds
// every use whose object really is a Bot, so a `b.d` on something else
// doesn't count.

/** Bot members only the think steps in src/sim/ai/bot/ use. */
const INTERNAL = ['rng', 'd', 'p', 'focus', 'choke', 'staged', 'seen', 'flags', 'chokeRoll', 'issue', 'mass', 'blob'];
const BOT_DIR = '/src/sim/ai/bot/';

/** `file:line: text` for each use of an INTERNAL Bot member outside BOT_DIR, in the program's source files under `root`. */
function outsideUses(program: ts.Program, root: string): string[] {
  const checker = program.getTypeChecker();
  const bad: string[] = [];
  for (const sf of program.getSourceFiles()) {
    const f = sf.fileName;
    if (!f.startsWith(root) || f.includes(BOT_DIR) || f.includes('/node_modules/')) continue;
    const visit = (n: ts.Node): void => {
      const name = ts.isPropertyAccessExpression(n) ? n.name : ts.isElementAccessExpression(n) && ts.isStringLiteral(n.argumentExpression) ? n.argumentExpression : null;
      if (name && INTERNAL.includes(name.text)) {
        const decl = checker.getSymbolAtLocation(name)?.declarations?.[0];
        const cls = decl?.parent;
        if (cls && ts.isClassDeclaration(cls) && cls.name?.text === 'Bot' && cls.getSourceFile().fileName.includes(BOT_DIR)) {
          const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
          bad.push(`${f.slice(root.length)}:${line + 1}: ${n.getText()}`);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return bad;
}

function program(root: string, files: string[], extra: Record<string, string> = {}): ts.Program {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, noEmit: true, skipLibCheck: true, types: [] };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host), exists = host.fileExists.bind(host);
  host.readFile = (p) => extra[p] ?? read(p);
  host.fileExists = (p) => p in extra || exists(p);
  const getSource = host.getSourceFile.bind(host);
  host.getSourceFile = (p, lang, ...rest) => (p in extra ? ts.createSourceFile(p, extra[p], lang) : getSource(p, lang, ...rest));
  return ts.createProgram([...files, ...Object.keys(extra)], options, host);
}

const ROOT = new URL('../..', import.meta.url).pathname;
const SRC = Object.keys(import.meta.glob('../../src/**/*.ts')).map((p) => ROOT + p.slice(6));

describe('Bot internals stay in src/sim/ai/bot/ (#344)', () => {
  it('every listed member is on Bot', () => {
    const b = new Bot(0, { difficulty: 1, personality: 'rusher' }, 1) as unknown as Record<string, unknown>;
    for (const m of INTERNAL) expect(m in b, m).toBe(true);
  });

  it('nothing outside src/sim/ai/bot/ uses them', () => {
    expect(SRC.length).toBeGreaterThan(100);
    expect(outsideUses(program(ROOT, SRC), ROOT)).toEqual([]);
  }, 60_000);

  it('the check catches a use, and ignores a same-named field on something else', () => {
    const probe = `${ROOT}src/sim/__probe__.ts`;
    const code = [
      "import { Bot } from './ai/bot';",
      'export const f = (bot: Bot, o: { d: number }) => bot.rng.next() + o.d;',
      "export const g = (bot: Bot) => bot['staged'];",
    ].join('\n');
    expect(outsideUses(program(ROOT, [], { [probe]: code }), ROOT)).toEqual(['src/sim/__probe__.ts:2: bot.rng', "src/sim/__probe__.ts:3: bot['staged']"]);
  }, 60_000);
});
