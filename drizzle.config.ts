// drizzle-kit config (dev-only migration generator). `npm run db:generate` writes drizzle/NNNN_*.sql from
// api/_db/schema.ts; `migrateDb` (api/_db/migrate.ts) is what applies them. Credentials are the local
// container's only: drizzle-kit is never pointed at a remote database.
import { defineConfig } from 'drizzle-kit'
import { LOCAL_DB_URL } from './api/_lib/env.ts'

export default defineConfig({
  dialect: 'postgresql',
  schema: './api/_db/schema.ts',
  // DRIZZLE_OUT lets the schema check (api/_db/generate.test.ts) generate into a temp copy.
  out: process.env.DRIZZLE_OUT ?? './drizzle',
  dbCredentials: { url: LOCAL_DB_URL },
})
