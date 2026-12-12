import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  readLambdaPolicyTemplate,
  renderLambdaPolicy,
  // @ts-expect-error plain .mjs without declarations
} from './infra-s3-lib.mjs'

type Statement = { Sid: string; Effect: string; Action: string | string[]; Resource: string | string[] }
type Policy = { Version: string; Statement: Statement[] }

const arr = (v: string | string[]) => [v].flat()
const template: Policy = readLambdaPolicyTemplate()
const statements = template.Statement
const actionsOn = (suffix: string) =>
  statements.filter((s) => arr(s.Resource).every((r) => r.endsWith(suffix))).flatMap((s) => arr(s.Action))

describe('infra/s3/iam-lambda-policy.json', () => {
  it('is valid JSON with the 2012-10-17 version, Allow statements only', () => {
    const raw = JSON.parse(readFileSync(new URL('../infra/s3/iam-lambda-policy.json', import.meta.url), 'utf8'))
    expect(raw.Version).toBe('2012-10-17')
    expect(statements.length).toBeGreaterThan(0)
    for (const s of statements) expect(s.Effect).toBe('Allow')
  })

  it('may write only under thumbs/*', () => {
    const writers = statements.filter((s) => arr(s.Action).some((a) => /^s3:Put/.test(a)))
    expect(writers.length).toBeGreaterThan(0)
    for (const s of writers) expect(arr(s.Resource)).toEqual(['arn:aws:s3:::<bucket>/thumbs/*'])
    expect(actionsOn('/thumbs/*').sort()).toEqual(['s3:PutObject', 's3:PutObjectTagging'])
  })

  it('may read only under media/*', () => {
    const readers = statements.filter((s) => arr(s.Action).some((a) => /^s3:Get/.test(a)))
    for (const s of readers) expect(arr(s.Resource)).toEqual(['arn:aws:s3:::<bucket>/media/*'])
    expect(actionsOn('/media/*').sort()).toEqual(['s3:GetObject', 's3:GetObjectTagging'])
  })

  it('has no wildcard action, no wildcard resource and no logs actions', () => {
    for (const s of statements) {
      for (const a of arr(s.Action)) {
        expect(a).toMatch(/^s3:[A-Za-z]+$/)
        expect(a).not.toContain('*')
      }
      for (const r of arr(s.Resource)) {
        expect(r).not.toBe('*')
        expect(r).toMatch(/^arn:aws:s3:::<bucket>\/(media|thumbs)\/\*$/)
      }
    }
  })

  it('has no Delete, ACL, Policy or List action', () => {
    const all = statements.flatMap((s) => arr(s.Action))
    for (const a of all) expect(a).not.toMatch(/Delete|Acl|Policy|List|Lifecycle|Cors|Encryption|PublicAccess/i)
  })
})

describe('renderLambdaPolicy', () => {
  const prod = 'promptpit-k7q2x'
  const rendered: Policy = renderLambdaPolicy(template, [prod, `${prod}-dev`])
  const resources = rendered.Statement.flatMap((s) => arr(s.Resource))

  it('fills the placeholder for the production and the -dev bucket', () => {
    expect(resources.sort()).toEqual(
      [
        `arn:aws:s3:::${prod}-dev/media/*`,
        `arn:aws:s3:::${prod}-dev/thumbs/*`,
        `arn:aws:s3:::${prod}/media/*`,
        `arn:aws:s3:::${prod}/thumbs/*`,
      ].sort(),
    )
    expect(JSON.stringify(rendered)).not.toContain('<bucket>')
  })

  it('keeps writes on thumbs/* of each bucket only', () => {
    const put = rendered.Statement.find((s) => arr(s.Action).includes('s3:PutObject'))!
    expect(arr(put.Resource).sort()).toEqual([`arn:aws:s3:::${prod}-dev/thumbs/*`, `arn:aws:s3:::${prod}/thumbs/*`])
  })

  it('does not change the template and refuses bad input', () => {
    expect(JSON.stringify(template)).toContain('<bucket>')
    expect(() => renderLambdaPolicy(template, [])).toThrow()
    expect(() => renderLambdaPolicy(template, ['*'])).toThrow()
    expect(() => renderLambdaPolicy(template, ['a/../b'])).toThrow()
  })
})
