// UI regression suite only (tests/ui); tests/unit and tests/emulator are Vitest. Needs `next dev -p 3137 -H 127.0.0.1`.
import { defineConfig } from '@playwright/test';

export default defineConfig({ testDir: 'tests/ui' });
