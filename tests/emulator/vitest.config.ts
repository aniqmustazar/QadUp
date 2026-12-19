// Emulator suite, separate from tests/unit. Run only under `firebase emulators:exec` (see docs/cron-setup.md).
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\\/g, '/');

export default defineConfig({
  root,
  resolve: {
    alias: [
      { find: /^@\//, replacement: root },
      // Route handlers run outside React Server Components here; the marker would throw.
      { find: /^server-only$/, replacement: `${root}node_modules/server-only/empty.js` },
    ],
  },
  test: {
    include: ['tests/emulator/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    fileParallelism: false,                                  // files share one emulator database
  },
});
