# PromptPit

A private, bilingual (English and Hebrew) app where students of the AI-dev course share prompts and the GitHub projects they built. It works like a small social network: a feed, posts, comments, likes, friends and alerts. A few demo people and posts are seeded next to the real ones.

## Join

- Open the app: **https://TBD.onrender.com** (the address is filled in after the first deploy).
- Ask the course admin for the **invite code**. You enter it on the "Create account" screen first, also when you plan to sign in with GitHub or Google.
- Sign up with an email and a password, or with GitHub or Google.
- Forgotten password: ask the admin to reset it.

**The first visit after a quiet period can take up to a minute.** The app runs on free hosting that goes to sleep when nobody uses it, and wakes up on the next visit. Later pages load fast.

## Install on a phone

- **Android (Chrome):** open the menu and choose "Install app" (or "Add to Home screen").
- **iPhone (Safari):** tap Share, then "Add to Home Screen". Open the app from the new icon.

Google sign-in does not work inside some in-app browsers. If it fails, open the link in Chrome or Safari, or sign in with email and password.

## What comes later

Phase 2 adds email sign-in links and password reset by email, more admin tools, a clean production database, push alerts and uploaded videos. Image posts, chat and a code market are planned before that. See `docs/SPEC.md` §12 and §13.1.

## Local development

You need Node 24, Docker Desktop and npm.

```
npm install
npm run db:up        # local Postgres in Docker
npm run db:reset     # migrate and seed the local database
npm run dev          # http://localhost:5173 (Vite plus the api/ routes)
```

- The local invite code is `local-invite`. Create an account with it on the welcome screen.
- Demo tools (Act as, Simulate activity, Reset demo data) exist in local development only.
- `GITHUB_TOKEN` is optional locally. Copy `.env.example` to `.env.local` to set it. Never prefix a variable with `VITE_`.
- Never point local development at the shared database. The dev server and the tests refuse a remote `DATABASE_URL`.
- `npm run db:down` stops the container. Quit Docker Desktop when you are not developing.

| Command | What it does |
|---|---|
| `npm run check` | database check, typecheck, lint and unit tests |
| `npm run e2e` | Playwright end-to-end tests (phone and desktop) |
| `npm run build` | production build into `dist/` |
| `npm start` | production server: serves `dist/` and `/api` on one port (run `npm run build` first) |
| `npm run verify` | everything above plus the dependency check, before a deploy |

## Hosting (for the owner)

One free Render web service (`render.yaml`) serves the app and the API from one origin. Neon free holds the database. Render deploys on every push to the branch named in `render.yaml`. The variables are set in the Render dashboard, never in git. Steps and design: `docs/PLAN.md` (RD.5) and `docs/superpowers/specs/2026-12-11-render-deploy-design.md`.
