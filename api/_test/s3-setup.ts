// Setup of the `s3` Vitest project (live S3 tests, `*.s3.test.ts`). No MSW here on purpose: MSW's unhandled-request
// error prints the request, and a signed URL or POST body holds the access key id and signatures.
// The test guard still runs: a non -test `S3_BUCKET` or a non-local `DATABASE_URL` stops the run.
import { guardTestEnv } from './guard.ts'

guardTestEnv()
