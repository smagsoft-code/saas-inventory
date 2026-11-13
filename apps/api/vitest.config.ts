import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/database/target-guard*.spec.ts'],
    root: './',
  },
});
