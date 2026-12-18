// Emulator suite, separate from tests/unit. Run only under `firebase emulators:exec` (see functions/README.md).
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  test: {
    include: ['tests/emulator/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    fileParallelism: false,                                  // files share one emulator database
  },
});
