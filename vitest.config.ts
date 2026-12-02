import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const slow = '**/*.slow.test.*';

export default defineConfig({
  test: {
    // The slow project has no tests until the build test exists.
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/shared/**/*.test.ts', 'src/server/**/*.test.ts'],
          exclude: [slow, '**/node_modules/**'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: [
            'src/client/**/*.test.{ts,tsx}',
            'src/dev/**/*.test.{ts,tsx}',
          ],
          exclude: [slow, '**/node_modules/**'],
        },
      },
      {
        test: {
          name: 'slow',
          environment: 'node',
          include: ['src/**/*.slow.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
  },
});
