import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    // Dropping a test database waits for a disk checkpoint, slow when files run in parallel.
    hookTimeout: 60_000,
    // Password hashing tests go over the default 5s when the CPU is busy.
    testTimeout: 30_000,
    include: ['**/*.spec.ts'],
  },
});
