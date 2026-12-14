# PromptPit

A private, bilingual (English and Hebrew) app where students of the AI-dev course share prompts and the GitHub projects they built. It works like a small social network: a feed, posts, comments, likes, friends and alerts. A post can carry 1 to 4 images (also as screenshots on a prompt or a project), you can upload a profile photo, and you can @mention a classmate in a caption or a comment. A few demo people and posts are seeded next to the real ones.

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

Phase 2 adds email sign-in links and password reset by email, more admin tools, a clean production database, push alerts and uploaded videos. Chat and a code market are planned before that. Image posts, a profile photo and @mentions are already in. See `docs/SPEC.md` §12 and §13.1.

## Local development

You need Node 24, Docker Desktop and npm.

```
npm install
npm run db:up        # local Postgres in Docker
npm run db:reset     # migrate and seed the local database
npm run lambda:install   # once per clone: the thumbnail Lambda's own packages (npm run check needs them)
npm run dev          # http://localhost:5173 (Vite plus the api/ routes)
```

- The local invite code is `local-invite`. Create an account with it on the welcome screen.
- Demo tools (Act as, Simulate activity, Reset demo data) exist in local development only.
- `GITHUB_TOKEN` is optional locally. Copy `.env.example` to `.env.local` to set it. Never prefix a variable with `VITE_`.
- Never point local development at the shared database. The dev server and the tests refuse a remote `DATABASE_URL`.
- Images need AWS: there is no local S3. With `BLOB_STORE` unset or `s3` and without the dev keys in `.env.local` (from `npm run aws:setup -- --dev`, owner) the app runs with image uploads paused and everything else works. The variable names are in `.env.example`.
- `npm run db:down` stops the container. Quit Docker Desktop when you are not developing.

| Command | What it does |
|---|---|
| `npm run check` | database check, typecheck, lint and unit tests |
| `npm run e2e` | Playwright end-to-end tests (phone and desktop) |
| `npm run build` | production build into `dist/` |
| `npm start` | production server: serves `dist/` and `/api` on one port (run `npm run build` first) |
| `npm run test:s3` | live tests of the image storage on the AWS `-test` bucket (needs the dev keys; part of `verify`, not of `check`) |
| `npm run verify` | everything above plus the S3 tests, the dependency check, the PWA e2e, the bundle size check and the secrets scan, before a deploy |

## Hosting (for the owner)

One free Render web service (`render.yaml`) serves the app and the API from one origin. Neon free holds the database. Render deploys on every push to the branch named in `render.yaml`. The variables are set in the Render dashboard, never in git. Steps and design: `docs/PLAN.md` (RD.5) and `docs/superpowers/specs/2026-12-11-render-deploy-design.md`.

## Image storage (for the owner)

- Images are files in a **private AWS S3 bucket**; the database holds only their records. The browser uploads straight to the bucket, our server checks each file, and a small Lambda makes thumbnails. The account stays on the **AWS Free plan and is never upgraded to Paid**: only S3 and one Lambda per environment, with a zero-spend budget and a reminder at month 5. The Free plan lasts 6 months.
- Setup (once, owner): `npm run lambda:build`, then `npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <name> --region eu-north-1`. It is a dry run; add `--apply` to run it and `--verify` to check it. Without `--dev` it sets up production (`--origin` needed), and the four S3 variables then go to the Render dashboard. Steps: `infra/s3/README.md`.
- Limits: 40 MB per person, 4 GB in total, 400 uploads a month for the whole cohort. Uploads pause when a limit is reached; viewing never stops. `npm run media:orphans` lists stray files and unattached rows (add `--delete` to remove them).
- **Before month 6, move the images to the database** (free for good): `npm run db:migrate -- --remote` (production needs `0006_media_blobs` first), then `npm run media:export -- --from s3 --to db --remote`, then add `BLOB_STORE=db` in the Render dashboard (it is not in `render.yaml`), then run the export again (it copies the uploads made in between and must say OK), then empty the bucket. The database store holds up to 350 MB.
- Design: `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md`; the database tables: `docs/DB-ARCHITECTURE.md`.
