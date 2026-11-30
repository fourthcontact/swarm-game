import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from '../../vite.config';

// The game's config, with vitest swapped for the shim (see vitest-shim.ts).
export default mergeConfig(base, defineConfig({ resolve: { alias: { vitest: fileURLToPath(new URL('./vitest-shim.ts', import.meta.url)) } } }));
