import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.render.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 30_000,
  },
});
