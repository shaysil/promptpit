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
            // Lazy routes and dialogs transform cold on a loaded machine; 5 s was too tight.
            testTimeout: 15000,
          },
        },
        {
          extends: true,
          test: {
            name: 'server',
            environment: 'node',
            include: ['api/**/*.test.ts', 'shared/**/*.test.ts', 'vite/**/*.test.ts'],
            setupFiles: ['./api/test/setup.ts'],
          },
        },
      ],
    },
  }),
)
