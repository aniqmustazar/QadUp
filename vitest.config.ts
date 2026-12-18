import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url)).replace(/\\/g, '/');

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: root },
      // Unit tests run server modules outside React Server Components; the marker would throw there.
      { find: /^server-only$/, replacement: `${root}node_modules/server-only/empty.js` },
    ],
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
