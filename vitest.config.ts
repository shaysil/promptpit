import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// Three projects. maxWorkers is capped at 2 for this low-memory machine.
// - web: jsdom, src/**.
// - server: node tests that need no Docker (api/_lib, shared/, vite/, non-database scripts and api tests).
// - db: tests that need the Postgres container. Selected by name, so a new database test can't land in `server` by
//   accident: `api/**/*.db.test.ts` and `scripts/db-*.test.ts`. Only this project runs the globalSetup that builds the
//   per-run template database, and only it gets the raised timeouts.
const DB_TESTS = ['api/**/*.db.test.ts', 'scripts/db-*.test.ts']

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
            // Slow machine under load (8 GB, two workers): a correct test must not fail on the clock. Assertions are unchanged.
            testTimeout: 15_000,
            // Vitest blanks every .css import, even ?raw, unless it is listed here. src/architecture.test.ts reads stylesheets as text.
            css: { include: [/\.css\?raw$/] },
          },
        },
        {
          extends: true,
          test: {
            name: 'server',
            environment: 'node',
            include: ['api/**/*.test.ts', 'shared/**/*.test.ts', 'vite/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
            exclude: [...configDefaults.exclude, ...DB_TESTS],
            setupFiles: ['./api/_test/setup.ts'],
          },
        },
        {
          extends: true,
          test: {
            name: 'db',
            environment: 'node',
            include: DB_TESTS,
            globalSetup: ['./api/_test/global-db.ts'],
            // Database tests clone a database per test; this machine is slow under memory pressure.
            testTimeout: 15_000,
            hookTimeout: 30_000,
            setupFiles: ['./api/_test/setup.ts', './api/_test/db-setup.ts'],
          },
        },
      ],
    },
  }),
)
