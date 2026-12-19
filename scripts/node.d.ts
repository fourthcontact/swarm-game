// The few Node APIs the scripts use (#320), declared by hand so scripts/ can be
// typechecked without adding @types/node. Add to it when a script needs more.
// Only scripts/tsconfig.json sees this file, so:
// - Globals here also apply to the src/ files a script imports. Declare only
//   what src/ never has, so src/ checks the same here as under the root config.
//   Node's timers are imported from 'node:timers' for that reason.
// - Scripts that tests import (goldens.ts, balance/battle.ts, …) are also
//   checked by the root config, without this file: keep Node out of them.
// - The DOM lib still applies (src/ needs it), so a script that touches
//   window or localStorage typechecks and then fails at run time.
// - skipLibCheck means mistakes in this file go unchecked: keep it small.

declare var process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code?: number): never;
};

/** Node's Buffer, as far as the scripts use it */
interface Buffer extends Uint8Array {
  toString(encoding?: 'utf8' | 'hex' | 'base64'): string;
}

declare module 'node:assert' {
  const assert: {
    strictEqual(actual: unknown, expected: unknown, message?: string): void;
    notStrictEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
  };
  export default assert;
}

declare module 'node:child_process' {
  export function execSync(command: string, options?: { stdio?: ('ignore' | 'pipe' | 'inherit')[] | 'ignore' | 'pipe' | 'inherit' }): Buffer;
}

declare module 'node:crypto' {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: 'hex' | 'base64'): string;
  }
  export function createHash(algorithm: string): Hash;
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readFileSync(path: string): Buffer;
  export function writeFileSync(path: string, data: string | Uint8Array): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
  export function dirname(path: string): string;
}

declare module 'node:timers' {
  export interface Timeout {
    unref(): this;
  }
  export function setTimeout(callback: () => void, ms?: number): Timeout;
  export function clearTimeout(timeout: Timeout | undefined): void;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
}

declare module 'node:worker_threads' {
  export class Worker {
    /** argv: appended to the worker's process.argv (threads.ts passes the probe's own) */
    constructor(file: string, options?: { argv?: string[] });
    on(event: 'message', listener: (message: any) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    on(event: 'exit', listener: (code: number) => void): this;
    postMessage(message: unknown): void;
    terminate(): Promise<number>;
  }
  export const isMainThread: boolean;
  export const parentPort: {
    on(event: 'message', listener: (message: any) => void): void;
    postMessage(message: unknown): void;
  } | null;
}

declare module 'node:zlib' {
  export function gzipSync(data: string | Uint8Array): Buffer;
}
