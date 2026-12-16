import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // DB/API tests share a process-global libSQL client — keep files
    // sequential so DATABASE_URL set-up stays deterministic.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
