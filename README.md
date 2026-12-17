# PromptPit

A private, bilingual (English and Hebrew) app where students of the AI-dev course share prompts and the GitHub projects they built. It works like a small social network: a feed, posts, comments, likes, friends and alerts. A post can carry 1 to 4 images (also as screenshots on a prompt or a project), you can upload a profile photo, and you can @mention a classmate in a caption, a comment or a chat message. A **code market** keeps the best of it findable: a prompt, a code snippet or a project can be listed with a title, a category and tags, then saved, rated and reviewed by classmates. Friends can **chat**: one to one, or in groups of up to 20, with text, images, code blocks and shared posts. Tap Like to like a post, or hold it (or press the up arrow on it) to choose one of six reactions. Likes, reactions, comments, alerts, new posts and messages show up live. A few demo people, posts and chats are seeded next to the real ones.

## Join

- Open the app: **https://promptpit.onrender.com**.
- Ask the course admin for the **invite code**. You enter it on the "Create account" screen first, also when you plan to sign in with GitHub or Google.
- Sign up with an email and a password, or with GitHub or Google.
- Forgotten password: ask the admin to reset it.

**The first visit after a quiet period can take up to a minute.** The app runs on free hosting that goes to sleep when nobody uses it, and wakes up on the next visit. Later pages load fast.

## Install on a phone

- **Android (Chrome):** open the menu and choose "Install app" (or "Add to Home screen").
- **iPhone (Safari):** tap Share, then "Add to Home Screen". Open the app from the new icon.

Google sign-in does not work inside some in-app browsers. If it fails, open the link in Chrome or Safari, or sign in with email and password.

## What comes later

Phase 2 adds email sign-in links and password reset by email, more admin tools, a clean production database, push alerts and uploaded videos. Image posts, a profile photo, @mentions, live updates, chat and the code market are already in. See `docs/SPEC.md` §12 and §13.1.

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
- Chat and live updates run locally with no extra setup: `npm run dev` also serves `/api/ws` (see Chat and live updates below). Two browsers signed in as two friends are enough to try it.
- `npm run db:down` stops the container. Quit Docker Desktop when you are not developing.

| Command | What it does |
|---|---|
| `npm run check` | database check, typecheck, lint and unit tests |
| `npm run e2e` | Playwright end-to-end tests (phone and desktop) |
| `npm run build` | production build into `dist/` |
| `npm start` | production server: serves `dist/` and `/api` on one port (run `npm run build` first) |
| `npm run test:s3` | live tests of the image storage on the AWS `-test` bucket (needs the dev keys; part of `verify`, not of `check`) |
| `npm run verify` | everything above plus the S3 tests, the dependency check, the PWA e2e, the bundle size check and the secrets scan, before a deploy |

## Chat and live updates

- **Where:** **Messages** is the third item of the navigation (a badge counts the conversations with unread messages, muted ones not counted). Start a chat with the **Message** button on a friend's profile, People card or likers row; make a group at `/messages/new` (a name and at least 2 friends, up to 20 members). **Send in a message** in a post's more menu shares a post.
- **The chat bubble:** from 1120 px wide, a round button with Pit thinking sits in the bottom corner (the unread count on it); it opens the list of chats, and choosing one opens a chat window. It hides on the Messages pages.
- **The chat dock:** from 1120 px wide, the Messages item opens a list of chats, and choosing one opens a small chat window along the bottom of the page (three at a time, older ones become heads). It hides on the Messages pages. Escape minimizes a window.
- **Live updates:** one WebSocket per tab, `/api/ws`, carries new messages, typing, "Seen", who is online, alerts, the Messages badge, the "N new posts" pill and like and comment counts. Changes are still sent over normal HTTP requests; the socket only pushes. If the socket is down the app polls every 30 s, and messages sent in the meantime show "Sending…" and are retried for 2 minutes (then "Not sent · Retry").
- **Privacy:** chats are private between their members; the admin has no access to chats they are not in. Settings → Privacy has **Show when I'm online** (off hides your status from friends and theirs from you).
- **On Render:** the one Node process (`npm start`, `server/index.ts`) accepts the upgrade and keeps every connection in memory, so the service must stay at **one instance** (a second instance would not see the first one's sockets). No new variable is needed: the allowed origin is `BETTER_AUTH_URL`. The free instance still sleeps after about 15 minutes without a request and drops its sockets; browsers reconnect by themselves when it wakes and catch up on what they missed. Whether an open idle tab keeps the instance awake is an owner check (PLAN RC.23). The `ws` package is the one runtime dependency this needs (`npm run deps:check` covers it).
- **Locally:** the dev bridge attaches the same upgrade to Vite's server; `npm run dev:e2e` does too. `npm run db:seed` adds three chats and a group among the seeded people and the demo student.
- Design: `docs/superpowers/specs/2026-12-11-realtime-and-chat-design.md`; the tables: `docs/DB-ARCHITECTURE.md` §4.6; as built: `docs/SPEC.md` §6.14 and §8.5.

## Code market

- **Where:** **Market** is the fourth item of the navigation (`/market`). **Code** is a post type (the **Code** shortcut in the composer, or `/compose?type=code`): code up to 20,000 characters, an optional language and GitHub or Gist source link, with a **Copy code** button. Tab inserts 2 spaces in the code box.
- **Listing:** a Prompt, a Code post or a project (a link to a GitHub repo) gets a **List in the market** switch in the composer, and **List in the market**, **Edit listing** and **Remove from the market** in the post's more menu. Only the author lists. A listing is the post itself, so removing it keeps the post.
- **Reputation:** members save, rate (1 to 5 stars, with an optional review) and use listings; nobody can save, rate or count as a use of their own. The average shows from 3 ratings ("New" before that). **Popular in the market** (a side card from 1120 px) shows the listings saved most in the last 30 days.
- **Search:** by title, tags, notes and the prompt or code text, in English and Hebrew, with or without niqqud, plus categories, tags and four sorts. It uses `pg_trgm` on Postgres (the migration `0007_code_market` creates the extension).
- **Production:** after a deploy that adds a migration, the owner runs `npm run db:migrate -- --remote` **before** pushing the code, and checks that the output names the remote (Neon) database. `npm run db:seed` adds the market seed (11 listings).
- Design: `docs/superpowers/specs/2026-12-11-code-market-design.md`; the tables: `docs/DB-ARCHITECTURE.md` §4.9; as built: `docs/SPEC.md` §6.15.

## Hosting (for the owner)

One free Render web service (`render.yaml`) serves the app and the API from one origin. Neon free holds the database. Render deploys on every push to the branch named in `render.yaml`. The variables are set in the Render dashboard, never in git. Steps and design: `docs/PLAN.md` (RD.5) and `docs/superpowers/specs/2026-12-11-render-deploy-design.md`.

## Image storage (for the owner)

- Images are files in a **private AWS S3 bucket**; the database holds only their records. The browser uploads straight to the bucket, our server checks each file, and a small Lambda makes thumbnails. The account stays on the **AWS Free plan and is never upgraded to Paid**: only S3 and one Lambda per environment, with a zero-spend budget and a reminder at month 5. The Free plan lasts 6 months.
- Setup (once, owner): `npm run lambda:build`, then `npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <name> --region eu-north-1`. It is a dry run; add `--apply` to run it and `--verify` to check it. Without `--dev` it sets up production (`--origin` needed), and the four S3 variables then go to the Render dashboard. Steps: `infra/s3/README.md`.
- Limits: 40 MB per person, 4 GB in total, 400 uploads a month for the whole cohort. Uploads pause when a limit is reached; viewing never stops. `npm run media:orphans` lists stray files and unattached rows (add `--delete` to remove them).
- **Before month 6, move the images to the database** (free for good): `npm run db:migrate -- --remote` (production needs `0006_media_blobs` first), then `npm run media:export -- --from s3 --to db --remote`, then add `BLOB_STORE=db` in the Render dashboard (it is not in `render.yaml`), then run the export again (it copies the uploads made in between and must say OK), then empty the bucket. The database store holds up to 350 MB.
- Design: `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md`; the database tables: `docs/DB-ARCHITECTURE.md`.
