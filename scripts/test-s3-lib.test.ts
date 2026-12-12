import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without declarations
import { s3TestEnv } from './test-s3-lib.mjs'

const FILE = [
  'AWS_REGION=eu-north-1',
  'S3_BUCKET=promptpit-x-dev',
  'S3_TEST_BUCKET=promptpit-x-test',
  'AWS_ACCESS_KEY_ID=AKIAFAKE',
  'AWS_SECRET_ACCESS_KEY="fake-secret-value"',
  'DATABASE_URL=postgres://u:p@ep-x.neon.tech/db',
].join('\n')

describe('s3TestEnv', () => {
  it('sets S3_BUCKET to the test bucket and takes only the four S3 variables from the file', () => {
    const env = s3TestEnv(FILE, { PATH: '/bin' })
    expect(env).toEqual({
      PATH: '/bin',
      AWS_REGION: 'eu-north-1',
      S3_TEST_BUCKET: 'promptpit-x-test',
      S3_BUCKET: 'promptpit-x-test',
      AWS_ACCESS_KEY_ID: 'AKIAFAKE',
      AWS_SECRET_ACCESS_KEY: 'fake-secret-value',
    })
  })

  it('lets the process environment win over the file', () => {
    expect(s3TestEnv(FILE, { AWS_REGION: 'eu-west-1' }).AWS_REGION).toBe('eu-west-1')
  })

  it('names what is missing, with the setup command and no value', () => {
    let message = ''
    try {
      s3TestEnv('AWS_REGION=eu-north-1\nAWS_ACCESS_KEY_ID=AKIAFAKE', {})
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('S3_TEST_BUCKET')
    expect(message).toContain('AWS_SECRET_ACCESS_KEY')
    expect(message).toContain('npm run aws:setup -- --dev')
    expect(message).not.toMatch(/AKIAFAKE|eu-north-1/)
  })

  it('fails without a file', () => {
    expect(() => s3TestEnv('', {})).toThrow('npm run aws:setup -- --dev')
  })
})
