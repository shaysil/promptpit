// Fake GitHub and Google for server tests: msw handlers for the endpoints Better Auth calls on a callback, and the two
// halves of a sign-in (start, then callback) with the state cookie carried over. No real provider is ever called.
import { generateKeyPairSync, sign } from 'node:crypto'
import { HttpResponse } from 'msw'
import { http } from 'msw/http'
import type { SocialProvider } from '../../shared/domain/social.ts'
import { cookieOf, type TestApp } from './request.ts'
import { server } from './setup.ts'

/** The `ServerEnv.oauth` of the tests. Not secrets. */
export const TEST_OAUTH = {
  github: { clientId: 'test-github-id', clientSecret: 'test-github-secret' },
  google: { clientId: 'test-google-id', clientSecret: 'test-google-secret' },
}

export interface FakeProfile {
  id: string
  /** Omit for a provider account with no email address. */
  email?: string
  /** Defaults to true. */
  verified?: boolean
  name?: string
}

/** The tokens the fake hands out, so tests can check that none of them is kept or printed. */
export const fakeTokens = (provider: SocialProvider, id: string) => ({
  accessToken: `${provider}-access-${id}`,
  refreshToken: `${provider}-refresh-${id}`,
})

const KID = 'test-key'
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')

/** A correctly signed Google ID token for `profile`: the library accepts it when the fake's keys are served. */
export function googleIdToken(profile: FakeProfile): string {
  const now = Math.floor(Date.now() / 1000)
  const body = `${encode({ alg: 'RS256', kid: KID, typ: 'JWT' })}.${encode({
    iss: 'https://accounts.google.com',
    aud: TEST_OAUTH.google.clientId,
    sub: profile.id,
    ...(profile.email === undefined ? {} : { email: profile.email, email_verified: profile.verified ?? true }),
    name: profile.name ?? 'Maya Rosen',
    picture: 'https://pictures.test/me.png',
    iat: now,
    exp: now + 600,
  })}`
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), keys.privateKey).toString('base64url')}`
}

/** Makes `provider` answer every code exchange with `profile`. A later call for the same provider replaces it. */
export function fakeProvider(provider: SocialProvider, profile: FakeProfile): void {
  const { accessToken, refreshToken } = fakeTokens(provider, profile.id)
  const tokens = { access_token: accessToken, refresh_token: refreshToken, token_type: 'bearer', expires_in: 3600 }
  if (provider === 'github') {
    server.use(
      http.post('https://github.com/login/oauth/access_token', () => HttpResponse.json({ ...tokens, scope: 'read:user,user:email' })),
      http.get('https://api.github.com/user', () =>
        HttpResponse.json({
          id: profile.id,
          login: `octo-${profile.id}`,
          name: profile.name ?? 'Maya Rosen',
          email: null,
          avatar_url: 'https://pictures.test/me.png',
        }),
      ),
      http.get('https://api.github.com/user/emails', () =>
        HttpResponse.json(profile.email === undefined ? [] : [{ email: profile.email, primary: true, verified: profile.verified ?? true }]),
      ),
    )
    return
  }
  server.use(
    http.post('https://oauth2.googleapis.com/token', () => HttpResponse.json({ ...tokens, id_token: googleIdToken(profile) })),
    http.get('https://www.googleapis.com/oauth2/v3/certs', () => HttpResponse.json({ keys: [jwk] })),
  )
}

export interface SocialFlowOptions {
  inviteCode?: string
  requestSignUp?: boolean
  cookie?: string
  path?: '/sign-in/social' | '/link-social'
  /** Client IP of both requests. */
  ip?: string
  /** Merged over the start request's body (forged or hostile input). */
  body?: Record<string, unknown>
  /** The app that receives the callback, when it differs (a rotated invite code). */
  callbackApp?: TestApp
  /** Runs while the person is "at the provider", between the start and the callback. */
  beforeCallback?: () => Promise<unknown>
}

/**
 * Starts a sign-in as the browser does, then, when the start succeeds, visits the callback the provider would send the
 * person back to. `callbackURL` is `/after`; errors return to `/welcome/create` (sign-up) or `/welcome`.
 */
export async function socialFlow(
  app: TestApp,
  provider: SocialProvider,
  opts: SocialFlowOptions = {},
): Promise<{ start: Response; callback?: Response; callbackUrl?: string }> {
  const ip = opts.ip ? { ip: opts.ip } : {}
  const start = await app.authFetch(`/api/auth${opts.path ?? '/sign-in/social'}`, {
    ...ip,
    ...(opts.cookie ? { cookie: opts.cookie } : {}),
    body: {
      provider,
      callbackURL: '/after',
      errorCallbackURL: `${opts.requestSignUp ? '/welcome/create' : '/welcome'}?next=%2Fafter`,
      ...(opts.requestSignUp === undefined ? {} : { requestSignUp: opts.requestSignUp }),
      ...(opts.inviteCode === undefined ? {} : { additionalData: { inviteCode: opts.inviteCode } }),
      ...opts.body,
    },
  })
  if (start.status !== 200) return { start }
  const { url } = (await start.clone().json()) as { url: string }
  const state = new URL(url).searchParams.get('state') ?? ''
  const callbackUrl = `/api/auth/callback/${provider}?code=fake-code&state=${encodeURIComponent(state)}`
  const cookie = [opts.cookie, cookieOf(start)].filter(Boolean).join('; ')
  await opts.beforeCallback?.()
  const callback = await (opts.callbackApp ?? app).authFetch(callbackUrl, { ...ip, cookie })
  return { start, callback, callbackUrl }
}
