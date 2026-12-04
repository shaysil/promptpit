import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// Two projects (PLAN M0.2). maxWorkers is capped at 2 for this low-memory machine.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      maxWorkers: 2,
      projects: [
        {
          extends: true,
          test: {
            name: 'web',
            environment: 'jsdom',
            include: ['src/**/*.test.{ts,tsx}'],
            setupFiles: ['./src/test/setup.ts'],
          },
        },
        {
          extends: true,
          test: {
            name: 'server',
            environment: 'node',
            include: [
              'api/**/*.test.ts',
              'shared/**/*.test.ts',
              'vite/**/*.test.ts',
              'scripts/**/*.test.ts',
            ],
            globalSetup: ['./api/test/global-db.ts'],
            // Database tests clone a database per test; this machine is slow under memory pressure.
            testTimeout: 15_000,
            hookTimeout: 30_000,
            setupFiles: ['./api/test/setup.ts'],
          },
        },
      ],
    },
  }),
)
