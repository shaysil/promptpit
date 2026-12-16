# GitHub and Google Sign-in Implementation Plan

> **Built 2026-12-10 (PLAN MS.1–MS.6); historical — do not execute.**

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Task state is also ticked in `docs/PLAN.md` (milestone MS).

**Goal:** Add GitHub and Google sign-in beside email + password, with the invite code still required to join, Connect buttons in Settings, and an admin accounts card with Reset password and Block.

**Architecture:** Better Auth's social providers behind the existing `api/auth` handler (extended allow-list), gated by server hooks so no user row is created without a valid invite code. The client asks the server for a provider URL and navigates to it; errors come back as `?error=` on the screen it started from.

**Tech Stack:** Better Auth 1.7.30 (installed; no new dependencies), Drizzle/Postgres (no migration: `account` and `user.banned` exist), React, i18next, Vitest + msw/node, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-social-sign-in-design.md`. Mockup: `docs/design/social-sign-in.html` (its `T` object holds the approved English and Hebrew copy).

## Global Constraints

- Everything in `CLAUDE.md`: data-layer boundary, i18n only (en + he, Hebrew impersonal), tokens only, logical CSS, one solid violet action per view/card, TypeScript `nodenext` rules for `api/` and `shared/`.
- No account is ever created without a valid invite code, by any route (fail closed).
- Server-only variables: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. A provider is on only when both of its values are set. Never read `.env.local`.
- Provider access, refresh and ID tokens are never stored.
- No new dependency. If one turns out to be needed, stop and follow the `dependency-check` skill.
- Branch `phase-1`; commits `feat(MS.n): <summary> (§6.2)`. Stage files by name; leave the untracked `Claude outputs/` and `docs/archive/C. Ring P-html*` alone.
- Each task ends with `npm run check` green.

## Review Focus

1. A used or expired callback URL (Back button, reload) → `/welcome` with the generic message, never a 500 or a second account. (Task 1)
2. The invite code is rotated while someone is at the provider → no account is created. (Task 1)
3. Coming Back from the provider page restores a frozen screen → the provider buttons work again. (Task 4)
4. Double-tapping a provider button → one start request. (Task 4)
5. A hand-edited `?error=<anything>` or hostile `?next=` → the generic message, nothing from the URL rendered, no off-site redirect. (Task 4)

---

### Task 1: Server: social sign-in and sign-up behind the invite code (MS.1)

**Files:**
- Create: `shared/domain/social.ts`, `api/_auth/social.ts`, `api/test/oauth.ts`, `api/_auth/social.db.test.ts`
- Modify: `api/_lib/env.ts` (+ its test), `api/_auth/auth.ts`, `api/_auth/handler.ts`, `api/_auth/lockout.ts`, `api/test/request.ts`, `.env.example`, `src/architecture.test.ts` (`SERVER_ENV` regex gains the four names)

**Interfaces (Produces):**
- `shared/domain/social.ts`: `SOCIAL_PROVIDERS = ['github', 'google'] as const`; `type SocialProvider`.
- `ServerEnv.oauth: Partial<Record<SocialProvider, { clientId: string; clientSecret: string }>>`.
- `api/_auth/social.ts`: `providerDisplayName(name: string, email: string): string` (trimmed, first 60 code points; empty → the email's local part, same limit).
- `api/_auth/lockout.ts`: `inviteRetryAfter(db: Db, ip: string | null): Promise<number>`, `recordInviteFailure(db: Db, ip: string | null): Promise<void>` (30 failures per hour per IP; no trusted IP → one shared bucket with `NO_IP_MULTIPLIER`).
- `api/test/oauth.ts`: `fakeProvider(provider, profile: { id: string; email?: string; verified?: boolean; name?: string })` (msw handlers on `api/test/setup.ts`'s server) and `socialFlow(app, provider, opts?: { inviteCode?: string; requestSignUp?: boolean; cookie?: string; path?: '/sign-in/social' | '/link-social' }): Promise<{ start: Response; callback?: Response; callbackUrl?: string }>`.
- HTTP: `GET /api/auth/providers` → `{ providers: SocialProvider[] }` (answered by our handler, no session); `POST /api/auth/sign-in/social` body `{ provider, callbackURL, errorCallbackURL, requestSignUp?, additionalData?: { inviteCode } }` → `{ url, redirect }`; `GET /api/auth/callback/{github,google}`.

- [ ] **Step 1: Commit the approved design and mockup** (`git add` the spec, this plan and `docs/design/social-sign-in.html`; message `docs: GitHub and Google sign-in design, mockup and plan (§6.2)`).

- [ ] **Step 2: Write the failing tests** in `social.db.test.ts` (both providers where `it.each` is cheap; env with `oauth` set and invite `Cohort-7`):

| Test | Assert |
|---|---|
| sign-up with a valid code | 302 to `callbackURL`; session cookie; one user, `emailVerified`, `role` from `ADMIN_EMAILS`, `image` null; profile, alert prefs, welcome package as for email sign-up; `account.providerId` = provider; `accessToken`, `refreshToken`, `idToken` all null |
| `requestSignUp` with wrong, empty, missing code | start is 403 `forbidden`/`bad_invite`; 0 users |
| client forges `additionalData.serverContext` / omits `requestSignUp` | 0 users |
| Sign in with an unknown provider account | callback redirects to `errorCallbackURL` with `error=signup_disabled`; 0 users |
| code rotated between start and callback (second app, same db, `inviteCode: 'cohort-8'`) | `error=BAD_INVITE`; 0 users |
| invite unset on the server | start 403; 0 users |
| provider email unverified | `error=email_not_verified`; 0 users |
| provider returns no email | `error=email_not_found` |
| same email as a password account | `error=account_not_linked`; still one `account` row |
| second provider, same verified email as a social account | signs into the same user; two `account` rows |
| returning user | no code needed; tokens still null |
| name of 80 code points with emoji / empty name | stored per `providerDisplayName`; handle created |
| callback URL used twice; callback with no state | redirect to `/welcome?error=…`, status 302, one user |
| `POST /sign-in/social` with `idToken` | 404 or 403; 0 users |
| `callbackURL: 'https://evil.test'` | refused, no redirect off-origin |
| 31 bad codes from one IP | 429 with `Retry-After`; a request without `requestSignUp` still gets 200 |
| `GET /api/auth/providers` | only configured providers; `[]` with none; unconfigured provider start is 404 |

- [ ] **Step 3: Run** `npx vitest run api/_auth/social.db.test.ts` (after `npm run db:up`). Expected: FAIL.

- [ ] **Step 4: Implement** in `auth.ts`:
  - `socialProviders` from `env.oauth`, each with `disableImplicitSignUp: true`; `onAPIError: { errorURL: `${env.authUrl}/welcome` }`.
  - `hooks.before` on `/sign-in/social`: refuse `body.idToken`; when `body.requestSignUp`, check `inviteCodeMatches(body.additionalData?.inviteCode, env.inviteCode)` (else the existing `BAD_INVITE`), then `addOAuthServerContext({ inviteCode })`.
  - `databaseHooks.user.create.before`: allow only `ctx.path === '/sign-up/email'`, or `'/callback/:id'` where `(await getOAuthState())?.serverContext?.inviteCode` still matches (`BAD_INVITE`) and `emailVerified` is true (`email_not_verified`). Every other path throws. Callback users get `providerDisplayName`.
  - `databaseHooks.account.create.before` and `update.before`: null the three tokens.
  - Rate rule `'/sign-in/social': { window: 60, max: 20 }`.
  - `handler.ts`: add the three paths to the allow-list, answer `/providers` itself, apply the invite-failure limit around `/sign-in/social` requests with `requestSignUp`.

- [ ] **Step 5: Run** the same command, then `npm run check`. Expected: PASS (including `src/architecture.test.ts` and the existing auth tests).

- [ ] **Step 6: Commit** `feat(MS.1): GitHub and Google sign-in behind the invite code (§6.2)`.

---

### Task 2: Server: connect, accounts list, reset, block (MS.2)

**Files:**
- Modify: `api/_auth/auth.ts`, `api/_auth/handler.ts`, `api/_data/routes/admin.ts`, `shared/data-api.ts`, `shared/domain/errors.ts`, `shared/http.ts`, `src/data/http/wire.ts` (the `accounts` schema, so types stay green)
- Test: `api/_auth/social.db.test.ts`, the existing admin route db test

**Interfaces:**
- Consumes: Task 1's `socialFlow`, `SocialProvider`.
- Produces: `POST /api/auth/link-social` `{ provider, callbackURL, errorCallbackURL }` → `{ url, redirect }`; `GET /api/auth/list-accounts` → trimmed to `[{ providerId: string }]`; `AccountSummary` gains `hasPassword: boolean`, `blocked: boolean`; `DATA_ROUTES.adminBlock(userId)` = `/api/data/admin/accounts/:userId/block`, `adminUnblock(userId)` = `…/unblock` (POST, 204); `DataErrorReason` gains `'blocked'`.

- [ ] **Step 1: Write the failing tests:**

| Test | Assert |
|---|---|
| connect while signed in, provider email differs | redirect to `callbackURL`; second `account` row on the same user; tokens null; user email unchanged |
| connect without a session; connect with `idToken` | 401; refused |
| provider account already on another user | `error=account_already_linked_to_different_user` |
| `list-accounts` | `[{providerId:'credential'},{providerId:'github'}]`, no other keys; 401 signed out |
| admin accounts list | includes social-only accounts with `hasPassword: false`; excludes seed people; no duplicate rows for two sign-in methods |
| reset password | removes `github`/`google` rows, keeps `credential`, ends sessions; provider sign-in afterwards follows the same-email rules |
| reset on a social-only account | 404, nothing removed |
| block | 204; sessions gone; password sign-in 403 `forbidden`/`blocked`; provider callback `error=BANNED_USER`, no session; list shows `blocked: true` |
| unblock | both sign-ins work again |
| block or unblock by a member; block yourself | 403; nothing changes |

- [ ] **Step 2: Run** `npx vitest run --project db api/_auth api/_data`. Expected: FAIL.

- [ ] **Step 3: Implement:** `account.accountLinking: { allowDifferentEmails: true }`; refuse `idToken` on `/link-social`; allow-list the two paths; handler maps `BANNED_USER` → 403 `forbidden`, reason `blocked`; admin routes use `auth.api.banUser` / `unbanUser` after `requireAdmin`; the list groups `account` rows per user.

- [ ] **Step 4: Run** `npm run check`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(MS.2): connect sign-ins, accounts list, reset and block (§6.12)`.

---

### Task 3: Data layer (MS.3)

**Files:**
- Modify: `src/data/repos.ts`, `src/data/http/session.ts`, `src/data/http/admin.ts`, `src/data/http/wire.ts`, `src/data/http/keys.ts`, `src/data/hooks.ts`, `src/data/index.ts`
- Test: `src/data/http/layer.test.ts`, `src/data/hooks.test.tsx`

**Interfaces:**
- Consumes: the HTTP shapes of Tasks 1 and 2.
- Produces:
  - `SessionRepo.socialProviders(): Promise<SocialProvider[]>`
  - `SessionRepo.startSocial(provider: SocialProvider, opts: { next: string } | { next: string; inviteCode: string }): Promise<string>` (the URL to visit; `inviteCode` present means sign-up: `requestSignUp: true`, `errorCallbackURL` `/welcome/create`, else `/welcome`, both carrying `?next=`; `callbackURL` = `next`)
  - `SessionRepo.connectedProviders(): Promise<string[]>` (provider ids, including `'credential'`)
  - `SessionRepo.startConnect(provider: SocialProvider): Promise<string>` (both URLs `/settings`)
  - `AdminRepo.setBlocked(userId: string, blocked: boolean): Promise<void>`
  - `useSocialProviders()`, `useConnectedProviders()`, `useAccounts()` returning `DataState<T>`

- [ ] **Step 1: Failing tests** with `test-server.ts`: each method sends exactly the method, path and body above (`startSocial` with a code → `additionalData: { inviteCode }`, `requestSignUp: true`; without → neither key); a 403 `bad_invite` rejects with that reason; `setBlocked` and `setPassword` refresh the accounts query.
- [ ] **Step 2: Run** `npx vitest run src/data`. Expected: FAIL.
- [ ] **Step 3: Implement.** `startSocial`/`startConnect` never navigate; the UI does.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(MS.3): data layer for social sign-in and account blocking (§8.3)`.

---

### Task 4: Sign in and Create account screens (MS.4)

**Files:**
- Create: `src/features/auth-ui/SocialButtons.tsx`, `src/features/auth-ui/social-error.ts`, `src/design/GoogleLogo.tsx`
- Modify: `WelcomePage.tsx`, `CreateAccountPage.tsx`, `auth-error.ts` (`blocked`), `src/i18n/en.json`, `src/i18n/he.json`, `src/app/dev/` gallery
- Test: `src/features/auth-ui/auth.test.tsx`

**Interfaces:**
- Consumes: Task 3's `startSocial`, `useSocialProviders`.
- Produces: `<SocialButtons providers={SocialProvider[]} pending={boolean} onPick={(p: SocialProvider) => void} />` (renders nothing, divider included, when `providers` is empty); `socialErrorKey(code: string): string`.

`socialErrorKey`: `access_denied` → `auth.social.cancelled`; `signup_disabled` → `auth.social.noAccount`; `account_not_linked` → `auth.social.accountExists`; `email_not_found`, `email_not_verified` → `auth.social.noEmail`; `BAD_INVITE` → `auth.error.badInvite`; `BANNED_USER`, `banned` → `auth.error.blocked`; `account_already_linked_to_different_user` → `auth.social.alreadyUsed`; anything else → `auth.social.failed`.

New copy not in the mockup (en / he):
- `cancelled`: "Sign-in was cancelled." / "הכניסה בוטלה."
- `noEmail`: "That account has no verified email address. Use another way to sign in." / "בחשבון הזה אין כתובת אימייל מאומתת. אפשר להיכנס בדרך אחרת."
- `alreadyUsed`: "That sign-in is already connected to another account." / "דרך הכניסה הזו כבר מחוברת לחשבון אחר."
- `failed`: "Sign-in didn't finish. Try again." / "הכניסה לא הושלמה. אפשר לנסות שוב."
- `blocked`: "This account is blocked. Ask your course admin." / "החשבון חסום. אפשר לפנות למנהל הקורס."
- Append to `auth.forgot.note`: "If you joined with GitHub or Google, use that button." / "מי שהצטרפו עם GitHub או Google נכנסים באותו כפתור."
- `auth.error.emailTaken`: "There's already an account with this email. Sign in instead, with your password or the GitHub or Google button." / "כבר יש חשבון עם האימייל הזה. אפשר להיכנס עם הסיסמה או עם כפתור GitHub או Google."

- [ ] **Step 1: Failing tests:** order on Sign in is providers, divider, form; on Create account invite code, providers, divider, name, email, password, and the code field is no longer after password; provider press on Create with an empty code shows `auth.error.missing` on the code field and calls nothing; with a code calls `startSocial` once with it, then `window.location.assign(url)`; two quick presses → one call; a `pageshow` event after pressing re-enables the buttons; `bad_invite` shows on the code field; `?error=account_not_linked` shows its message; `?error=<img src=x>` shows `auth.social.failed` and the string appears nowhere; `?next=//evil.test` is passed on as `/`; no providers → no buttons and no divider; the `noAccount` message links to Create account; Hebrew renders.
- [ ] **Step 2: Run** `npx vitest run src/features/auth-ui`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `promptpit-design` skill: `Button variant="secondary" size="lg"`, `GitHubLogo`, `GoogleLogo` (official four colours, so it lives in `src/design/`; never mirrored).
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(MS.4): GitHub and Google buttons on sign in and create account (§6.2)`.

---

### Task 5: Settings: connected sign-ins and the admin accounts card (MS.5)

**Files:**
- Create: `src/features/settings/ConnectedSignIns.tsx`, `src/features/settings/AdminAccounts.tsx`, `src/features/settings/ResetPasswordDialog.tsx`, `src/features/settings/settings.test.tsx`
- Modify: `SettingsPage.tsx`, `src/i18n/en.json`, `he.json`

**Interfaces:** Consumes Task 3's hooks and methods, Task 4's `socialErrorKey` and `GoogleLogo`, `ConfirmDialog`, `DataStates`.

- [ ] **Step 1: Failing tests:** connected provider shows "Connected", the other a Connect button that calls `startConnect` and assigns the URL; an unconfigured provider has no row; no providers → no card; `?error=account_already_linked_to_different_user` shows its message; the accounts card renders only for `role === 'admin'` (a member makes no accounts request); Reset password only when `hasPassword`; no Block or Reset on your own row; Block opens `ConfirmDialog` (`tone="danger"`) and calls `setBlocked(id, true)`; a blocked row shows the Blocked badge and Unblock (no confirm); the reset dialog refuses under 8 characters, calls `setPassword`, and says GitHub and Google were disconnected; loading, error and offline states; emails are `dir="ltr"`.
- [ ] **Step 2: Run** `npx vitest run src/features/settings`. Expected: FAIL.
- [ ] **Step 3: Implement** to the mockup's sections 3 and 5. Rows wrap their buttons under the name at 390 px. Change password stays with M8.2.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(MS.5): connected sign-ins and admin accounts in Settings (§6.10, §6.12)`.

---

### Task 6: e2e, spec and owner setup (MS.6)

**Files:**
- Create: `tests/e2e/social.spec.ts`
- Modify: `.env.e2e` (fake `GITHUB_CLIENT_ID=e2e-github` etc.), `docs/SPEC.md` (§4, §6.2, §6.10, §6.12, §8.6, §12, §13.1 dated 2026-12-10), `docs/PLAN.md` (MS ticks; M8.2 note that the accounts card exists; M9.2 note: `navigateFallbackDenylist` must cover `/api/`; M10.1 owner setup steps from the spec's "What the owner does"; note that the client-bundle secret check, `scripts/check-secrets.mjs`, must include the four new names)

- [ ] **Step 1: Write the e2e**, en and he: on Sign in, route `https://github.com/**` to a stub page, press the GitHub button, assert the requested URL has `client_id=e2e-github` and a `redirect_uri` ending `/api/auth/callback/github`; same for Google; Create account with a wrong code stays on the page with the code error; admin blocks a freshly created member, who then sees the blocked message, and unblocks; no horizontal scroll at 390 px.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/social.spec.ts tests/e2e/auth.spec.ts --workers=1`. Expected: PASS. Fix `auth.spec.ts` selectors only if the field order broke them, without weakening assertions.
- [ ] **Step 3: Amend the spec and plan docs.**
- [ ] **Step 4: Run** `npm run verify`, then a `ui-verifier` pass (phone/desktop × light/dark × en/he) against the mockup; screenshots under `.verify/MS/`.
- [ ] **Step 5: Commit** `feat(MS.6): social sign-in e2e, spec and setup notes (§6.2, §13.1)`.

**Left for the owner (not a code task):** create the OAuth apps, set the four values, then one real sign-up and sign-in per provider locally and after deploy, including the installed phone app.
