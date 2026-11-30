// The few `expect`s tests/rig.ts makes, outside vitest (#319): the capture
// runs the rig under plain vite-node, where importing vitest throws.
import assert from 'node:assert';

export const expect = (a: unknown) => ({
  toBe: (b: unknown) => assert.strictEqual(a, b),
  toEqual: (b: unknown) => assert.deepEqual(a, b),
  not: { toBeNull: () => assert.notStrictEqual(a, null) },
});
