# Deploy PromptPit on Render, Neon and AWS S3 — design

Date: 2026-12-11. Status: approved 2026-12-11 (PLAN RD). Replaces the Vercel deploy in SPEC §8.8 and PLAN M10 (and the `vercel.json` parts of M9.5).

## Deploy stack (owner decision 2026-12-11)
| Tool | Role | Plan | When it joins the deploy |
|---|---|---|---|
| **Render** | One web service: the SPA, `/api/data/*` and `/api/auth/*` from one origin (`https://<service>.onrender.com`) | Free web service | First deploy (RD) |
| **Neon** | Postgres: all app data, and the image records once images exist | Free plan, created at neon.tech | First deploy (RD) |
| **AWS S3** | Private bucket for image files (posts and avatars), plus the thumbnail Lambda and the IAM users it needs | AWS Free plan only (owner rule: stay in the free tier) | With the images milestone (`2026-12-11-images-and-mentions-design.md`), after RD |

Nothing else is used to host or deploy: no Vercel, no Render Postgres, no CDN, no infrastructure as code. Locally, Docker runs Postgres. Images use separate AWS dev and test buckets (owner decision 2026-12-11).

**S3 on Render, once the images milestone ships:** the Render service gets four more server-only variables, `AWS_REGION`, `S3_BUCKET`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` (`sync: false` in `render.yaml`, values only in the dashboard; `S3_ENDPOINT` stays unset in production). The bucket's CORS allows `POST` from the Render origin, and the CSP's `connect-src` (`server/headers.ts`) adds the bucket origin. Keep the bucket in the same region as Render and Neon (default Frankfurt, `eu-central-1`). The bucket, IAM, lifecycle rule and Lambda setup are in the images-and-mentions design. RD itself does not add these variables, because the app does not read them yet.

## Why
The course requires the project to be hosted on **Render**. Everything else stays the same: the classmates get one production URL plus the invite code, and they share one Postgres database. The app was built for Vercel (static SPA + `api/` functions, `vercel.json` rewrites), so the hosting layer has to change. The app itself stays the same.

## Goals
- One production URL on Render that serves the SPA and `/api/*` from the **same origin** (sign-in cookies and `BETTER_AUTH_URL` work unchanged).
- Database: **Neon free tier**, created directly at neon.tech (no Vercel integration). Pooled URL for the app, direct URL for the owner's `db:migrate` / `db:seed -- --remote`.
- Free plans only (Render free web service, Neon free, and later the AWS Free plan for S3).
- The production safety checks that today key on `VERCEL=1` (secrets required, https origin, no dev tools, no remote-database refusal) apply on Render.
- Local development, tests and e2e are unchanged (`npm run dev` still uses the Vite bridge).

## Non-goals
- Keeping a working Vercel deploy. `vercel.json` is removed; the `api/` handlers stay Web-standard, so going back would be cheap, but it is not maintained.
- Render Postgres (its free database expires after ~30 days).
- Preview environments, custom domain, Docker image, CI-driven deploys beyond Render's auto-deploy from the branch.

## Anti-goals (would be a failure even if it "works")
- Demo tools (`/api/data/dev/*`) reachable in production.
- A secret in the client bundle, in git, or in logs.
- `npm run dev` or tests able to reach Neon because a deployment flag leaked into a local env file.
- Production silently running with dev defaults (dev auth secret, `local-invite`).

## Constraints
- Render free web service sleeps after ~15 min without traffic; the next visit waits up to ~1 min. Neon free also scales to zero. Accepted; the README tells classmates the first load can be slow.
- Render sets `RENDER=true` in its runtime environment. Render does not read `.env` files from the repo; variables are set in the dashboard (it accepts a pasted/uploaded `.env` for bulk entry).
- `api/` and `shared/` are written for `module: nodenext` with `erasableSyntaxOnly: true`, so Node ≥ 22.18 can run them directly with built-in type stripping. `engines` already says `>=22.22`.
- `.npmrc` has `ignore-scripts=true`; no new dependency should need install scripts. Prefer no new dependencies at all.
- Machine limits (CLAUDE.md) and the data-layer, i18n and secret rules still apply.
- The Hobby "12 functions" limit no longer applies, but `api/data/index.ts` and `api/auth/index.ts` stay the only two entries.

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | **One Render web service**: a small Node server serves `dist/`, routes `/api/data/*` and `/api/auth/*` to the existing handlers, and falls back to `index.html` | One origin, one deploy, reuses the dev bridge's Node↔Request adapter, no new deps. The whole app sleeps when idle | **Chosen by the owner** |
| B | Render static site for the SPA + a web service for `/api` | Pages load from a CDN even while the API sleeps, but two services, and either a Render proxy rewrite (unverified) or two origins with cross-site cookies | Not chosen |
| — | Render Postgres instead of Neon | Free instance expires after ~30 days and the cohort loses its data | Not chosen; Neon free kept |

## The design
The owner decided: Render, approach A, Neon free. Everything below is the designer's call unless marked otherwise, for the owner to correct.
1. **Production server** (`server/`, new): plain `node:http`, no framework.
   - `/api/data/*` → `api/data/index.ts`, `/api/auth/*` → `api/auth/index.ts`, imported statically (no filesystem resolution of arbitrary paths). The handler runs with the **original URL** (the router already accepts that shape, as in the dev bridge); no `__path` rewrite.
   - Exported method → handler; HEAD falls back to GET without a body; missing method → 405 with `Allow`; unknown `/api/*` → JSON 404; thrown error → 500 `{ error: { code: 'server_error' } }`, logged by error name only (same rule as `logFailure`).
   - Everything else: a file from `dist/` if it exists (no path escapes out of `dist/`), else `dist/index.html`.
   - The Node `IncomingMessage` → `Request` and `Response` → `ServerResponse` code is **shared** with `vite/api-dev-plugin.ts` (extracted into one module both import), not copied.
   - The request URL's origin comes from `BETTER_AUTH_URL`, not from the `Host` header, so the routers' same-origin checks can't be fooled by a forged Host.
   - Listens on `process.env.PORT` (Render sets it), `0.0.0.0`.
   - **Client IP for the sign-in rate limits** (`api/_auth/auth.ts` trusts `x-real-ip`, then `x-vercel-forwarded-for`): the server deletes any client-sent `x-real-ip` / `x-vercel-forwarded-for`, then sets `x-real-ip` from the entry Render's proxy appends to `X-Forwarded-For` (the rightmost one), falling back to the socket address. So a client can't pick its own rate-limit bucket. M10.2 checks on the live URL that a forged `X-Real-IP` doesn't change the bucket. (Designer's call.)
   - Headers: the server has one place that sets response headers. It sets `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` now. The CSP stays in M9.5, which now fills in this server hook instead of `vercel.json`. (Designer's call: the CSP needs tuning as M4–M9 add features.) Hashed assets under `/assets/` get a long immutable cache; `index.html` and the service worker get `no-cache`.
2. **Environment detection** (`api/_lib/env.ts`): "deployed" means `VERCEL=1` **or** `RENDER=true` (rename `onVercel` to something like `deployed`). Error messages say "deployed" rather than "on Vercel". The dev bridge's `loadServerEnv` never copies `RENDER` from an env file (as with `VERCEL`), and `api/_test/guard.ts` deletes `RENDER` too. Tests cover each.
3. **Render config** (`render.yaml`, new, Blueprint): one free `web` service, Node runtime, branch to deploy, build `npm ci --include=dev && npx vite build` (no `tsc -b` on Render: the free instance has 512 MB, and type checks already run locally in `npm run verify` before every deploy; designer's call), start `npm start` (`node server/index.ts`), health check `GET /api/data/health` (or an existing cheap route; builder picks), env vars declared with `sync: false` so values are entered in the dashboard, never in git. `engines.node` pinned to one major.
4. **Remove** `vercel.json`. M9.5's headers move into the server (step 1).
5. **Neon**: free project created by the owner at neon.tech, region near Render's (both in the same region, e.g. Frankfurt or US East). `DATABASE_URL` = pooled string (on Render); `DATABASE_URL_UNPOOLED` = direct string (only in the owner's `.env.production.local`, for `db:* --remote`).
6. **Owner's env files**: the owner's new **`.env` must be renamed to `.env.production.local`**. Reason: Vite (and the dev bridge) load `.env` in every mode, so production values there would be pulled into `npm run dev` and e2e (the bridge would refuse the Neon URL and stop, or worse, local dev would sign sessions with the production secret). `db:* --remote` already reads `.env.production.local`. The owner pastes the same values into Render's dashboard.
7. **Docs**: SPEC §8.2/§8.6/§8.8/§11/decisions and PLAN M9.5 and M10 rewritten for Render + Neon (owner checkpoint steps: create Neon project, create Render service from the Blueprint, set variables, migrate + seed from the owner's terminal, OAuth callbacks on the `onrender.com` origin). CLAUDE.md mentions of Vercel updated. README for classmates mentions the slow first load.
8. **Verification**: unit tests for the server (routing, static fallback, path escape, 404/405/500, HEAD, origin from `BETTER_AUTH_URL`, headers) in the `server` Vitest project; a local production smoke run (`npm run build && npm start` against the Docker database with production-like env) before the first deploy; then M10.2's smoke test on the Render URL (401 without a session on `/api/data/feed`, 404 on `/api/data/dev/reset`).

## Left to the builder
- Module and file names under `server/` and for the shared adapter; whether static files are served with a tiny hand-written handler or `node:fs` streams (no new dependency either way).
- Exact cache-control values and MIME table.
- Whether to run TypeScript on Render with Node's type stripping (preferred) or bundle with `vite build --ssr`; pick whichever works with `api/`'s imports and record why.
- Which route is the health check.
- Ordering of the PLAN tasks (likely: a new task before M10.1 for server + env detection, then M10.1/M10.2 rewritten).
