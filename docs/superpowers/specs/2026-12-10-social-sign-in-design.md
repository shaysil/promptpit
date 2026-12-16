# Sign in with GitHub and Google: design

Status: **approved by the owner, 2026-12-10**, including Block / Unblock and the accounts screen in this milestone.
Mockup: `docs/design/social-sign-in.html`.
Built 2026-12-10 (PLAN MS). Where the build settled something differently or further, it says so below; SPEC §13.1 lists them.

## Intent

Add **GitHub** and **Google** sign-in next to email + password, with the cohort invite code still required to join.
The owner chose the providers and the flow. The owner did not state a reason; nothing here depends on one.

## Goals

- A new classmate can create an account with GitHub or Google after entering the invite code.
- A returning classmate signs in with one tap.
- Someone with a password account can connect GitHub or Google to it.
- No account is ever created without a valid invite code, by any route.
- Email + password keeps working as it does today. English and Hebrew, phone and desktop.

## Non-goals

Facebook, magic links, passkeys, username sign-in, disconnecting a provider, setting a password on a GitHub/Google
account, importing the provider's photo (avatars stay as §6.9 says), filling in the GitHub username from the GitHub
sign-in, sign-in on preview deployments.

## Anti-goals (a failure even if it works)

- A person with no invite code gets in.
- Signing in with GitHub or Google hands someone an account that another person registered.
- Provider secrets reach the browser, the logs or the repo; provider access tokens sit readable in the database.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Code first (picked by the owner)**: the code is entered on Create account before any button works | No account exists without a code. A new person who starts on Sign in is sent to Create account |
| B. Code after the provider returns | Smoother first click, but half-joined accounts exist, every route must block them, and accounts can't be deleted |

## Screens

**Create account** (`/welcome/create`): invite code first, then Continue with GitHub, Continue with Google, a divider,
then name, email, password and Create account. Pressing a provider button with an empty or wrong code shows the same
code error as the form and does not leave the app. Name, email and password are not needed for the provider buttons.

**Sign in** (`/welcome`): Continue with GitHub, Continue with Google, a divider, then today's form. A provider account
that has no PromptPit account creates nothing and returns here with "No account yet. Create one with the cohort code."
and a link to Create account.

Provider buttons are neutral (the view's one violet button stays the form's submit). Logos never mirror in RTL; the
Google mark follows Google's branding rules and lives in `src/design/`.

**After the provider returns:** the person lands where they were headed (the same safe `next` rule as today), or on
onboarding if new. The welcome package, handle and admin role (`ADMIN_EMAILS`) work as for email sign-up.

**Errors** come back to the screen the person started from, with a plain message in both languages: cancelled at the
provider; no account yet; an account with this email exists ("Sign in with your password, then connect it in
Settings"); the provider gave no verified email; the wrong invite code; a blocked account; a provider account already
connected to someone else; anything else ("Sign-in didn't finish. Try again."). One exception: a callback that was
already used or cannot be read no longer says where it started, so it goes to Sign in. A callback that the server fails
to process lands there too. Someone already signed in (connecting from Settings) who arrives that way goes on to
Settings, where the Connected sign-ins card shows the message.

**While the provider list loads** its place is held. A list already loaded stays on screen while offline; after a
failed first load the form stays usable and the person retries from below it.

**Settings, Account:** "Connected sign-ins" lists GitHub and Google, each **Connected** or a **Connect** button.
**Change password** (when M8.2 builds it) is hidden for accounts with no password. The Forgot password note adds:
"If you joined with GitHub or Google, use that button." The email-already-taken error says the same.

## Rules

1. **Invite code.** Checked on the server before the redirect, and the proof travels in server-controlled state
   (`addOAuthServerContext`), never in client data. Creating a user from a provider callback requires that proof
   (fail closed). The direct ID-token variants of the social and link endpoints are refused.
2. **No implicit sign-up** from Sign in (`disableImplicitSignUp`).
3. **Verified email only** to create an account from a provider.
4. **Same email, existing password account:** refused (library default, since we never verified that email).
   **Same email, existing GitHub/Google account:** the second provider links automatically, since both emails are
   verified.
5. **Connect from Settings** works only while signed in, and the provider email may differ from the account email
   (people often use another address on GitHub). One provider account can belong to only one PromptPit account.
6. **Guessing** the invite code through the social route is no easier than through email sign-up. Rate limits must still
   allow a classroom on one IP to sign in. *(As built)* email and social sign-up share one limit: 30 wrong codes an hour
   per IP.
7. **Names** from a provider follow the display-name rule: trimmed, cut to 60 code points, with a fallback when empty.
8. **Admin accounts list** shows every real account, by name and email (no handle, as in the mockup); Reset password
   appears only for accounts that have a password. A reset also **removes the account's connected GitHub and Google
   sign-ins** and **marks its email unverified**, so a wrong or hostile connection (a shared computer, a stolen
   password) can be undone and the same address can't link itself back. The owner of the account connects again from
   Settings. **Known limitation:** an account with no password can't have a wrong second connection removed except by
   Block (or by hand in the database).
9. A provider with no credentials configured shows no button; email + password still works.

## Blocking a member (approved)

Before this, §6.12 stopped a misbehaving member by deleting content, resetting the password and rotating the code. A
password reset does not stop a GitHub or Google sign-in on an account with no password. So an admin-only **Block /
Unblock** button on the accounts list ends the person's sessions and refuses all sign-ins (the auth library's ban
feature). This brings part of the Phase 2 "disabling accounts" forward; content stays and is deleted by hand as before.
Admins can block other admins, as they can reset them, but not themselves.

Timing: the accounts list, Reset and Block were built in this milestone (not left to M8.2), so the app never goes live
with social sign-in and no way to shut someone out.

## Constraints

- Better Auth 1.7.30 (installed), no new auth dependency. `api/auth/index.ts` keeps being the one auth function; its
  endpoint allow-list gains social sign-in, the two callbacks, link and the list of connected accounts.
- Data-layer boundary: only `src/data/` calls `/api/auth/*`.
- New server-only variables: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
  (`.env.example`, the client-bundle secret checks and the architecture test learn them).
- The service worker (M9.2) must not answer `/api/auth/*` navigations with the app shell.
- Spec amendments: §3.2 non-goals, §6.2, §6.11 (Settings), §6.12, §8.6, §12, §13.1, and the sections that mention
  sign-in alongside them.

## Testing

Server tests against the test database with the provider endpoints faked: every create path with and without a code,
rules 2 to 5 and 7, blocking if approved. Component tests for the buttons, errors and Connect states. e2e in English
and Hebrew up to the redirect to the provider (real providers are not called). One manual check per provider locally
and on the deployed app, including an installed phone app. Google refuses sign-in inside some in-app browsers; email +
password remains the way in there.

## What the owner does

- GitHub: one OAuth app per address (GitHub allows one callback each): local and production. Callback
  `<origin>/api/auth/callback/github`.
- Google: one OAuth client with both callbacks (`<origin>/api/auth/callback/google`), consent screen **published**
  (testing mode admits only listed people).
- Put the four values in `.env.local` and the Render dashboard. Never in chat.

## Left to the builder

Task split (planned as one new milestone, before the first deploy so one smoke test covers it), route and state
shapes, how the client learns which providers are on, rate-limit numbers, how provider tokens are discarded or
encrypted, exact copy and Hebrew wording.
