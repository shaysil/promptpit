import { configDefaults, defineConfig, mergeConfig, type TestProjectConfiguration } from 'vitest/config'
import viteConfig from './vite.config.ts'

// Four projects. maxWorkers is capped at 2 for this low-memory machine.
// - web: jsdom, src/**.
// - server: node tests that need no Docker (api/_lib, shared/, vite/, non-database scripts and api tests).
// - db: tests that need the Postgres container. Selected by name, so a new database test can't land in `server` by
//   accident: `api/**/*.db.test.ts`, `server/**/*.db.test.ts` and `scripts/db-*.test.ts`. Only this project runs the globalSetup that builds the
//   per-run template database, and only it gets the raised timeouts.
const DB_TESTS = ['api/**/*.db.test.ts', 'server/**/*.db.test.ts', 'scripts/db-*.test.ts']
// Live S3 tests (they call AWS): only the `s3` project runs them, through `npm run test:s3`.
const S3_TESTS = ['**/*.s3.test.ts']
// The `s3` project exists only when `npm run test:s3` (scripts/test-s3.mjs) sets PP_S3_TESTS=1, so a plain `vitest run`
// (`npm run check`) never lists it and never calls AWS. No MSW in its setup: MSW's unhandled-request error would print
// signed URLs and POST bodies.
const S3_PROJECT: TestProjectConfiguration = {
  extends: true,
  test: {
    name: 's3',
    environment: 'node',
    include: S3_TESTS,
    // Agent worktrees hold copies of the same files.
    exclude: [...configDefaults.exclude, '.claude/**'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    setupFiles: ['./api/_test/s3-setup.ts'],
  },
}

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      maxWorkers: 2,
      projects: [
        ...(process.env.PP_S3_TESTS === '1' ? [S3_PROJECT] : []),
        {
          extends: true,
          test: {
            name: 'web',
            environment: 'jsdom',
            include: ['src/**/*.test.{ts,tsx}'],
            setupFiles: ['./src/test/setup.ts'],
            // Slow machine under load (8 GB, two workers): a correct test must not fail on the clock. Assertions are unchanged.
            testTimeout: 15_000,
            // The suite-level beforeAll hooks warm the lazy chunks of the app (src/app/shell.test.tsx, ProfileMenu.test.tsx,
            // walking-pit-only-on-start.test.tsx and others). That is the cold load of the page graph plus node_modules read
            // from disk (Base UI, react-markdown): 3 to 7.5 s measured on a lightly loaded machine (2026-12-13), against the
            // 10 s hook default that was lower than the test limit above. Under `npm run check` with other builds running it
            // went past 10 s. The warm-up is the cost every test of the file would otherwise pay, so it gets a generous limit.
            hookTimeout: 60_000,
            // Vitest blanks every .css import, even ?raw, unless it is listed here. src/architecture.test.ts reads stylesheets as text.
            css: { include: [/\.css\?raw$/] },
          },
        },
        {
          extends: true,
          test: {
            name: 'server',
            environment: 'node',
            include: ['api/**/*.test.ts', 'shared/**/*.test.ts', 'vite/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts', 'lambda/**/*.test.ts'],
            exclude: [...configDefaults.exclude, ...DB_TESTS, ...S3_TESTS],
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
