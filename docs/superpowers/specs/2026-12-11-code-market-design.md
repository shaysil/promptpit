# Code market: design

Date: 2026-12-11. Status: **built, and amended on 2026-12-17 to match the code** (PLAN task MK.18); `docs/SPEC.md` §6.15 and the §13.1 entry of 2026-12-17 are the as-built text, and this file keeps the reasons. Where a line below says *(as built: …)* the code differs from the first draft. This is Spec 3 of 3. It comes after the Render deploy, Spec 1 (`2026-12-11-images-and-mentions-design.md`) and Spec 2 (`2026-12-11-realtime-and-chat-design.md`).

**Order (owner decision 2026-12-11):** Render deploy, then Spec 1, then Spec 2, then this spec. Everything here assumes they are built: one Node server on Render, Spec 1's images and mentions, Spec 2's live events and the Messages navigation item.

It amends SPEC §3.2 (removes "post search" for the market only, and "hashtags" in the form of market tags), §6.1, §6.3, §6.4, §6.10, §6.11, §8.3, §8.4, §8.5 and §13.1.

## Why
The owner's reason is **showcase and reputation**. Members should build a visible track record of the useful things they give the cohort: prompts, prompt packs, agent skills, CLAUDE.md files and code snippets. Today good work scrolls away in the feed and leaves no trace. The market keeps the best of it findable, and shows who made it and how much others used and liked it.

## Goals
- Any **Prompt**, **Code** (new) or **project** post (a Link post with a GitHub repo) can be **listed in the market**, with a title, a category, tags and usage notes.
- A new **Code** post type for snippets and components.
- **Getting the code:** Copy in place, Open on GitHub (with the in-app code viewer, §6.5.4), and **Use this template** for GitHub template repos.
- **Reputation signals** on each listing: **saves**, **ratings with optional reviews**, and a **"used" count**.
- **Discovery:** categories and tags, search (Hebrew and English), and sorts (newest, most saved, most used, top rated).
- A **Market** navigation item and a **Popular in the market** card in the desktop side column.

## Non-goals
- Money in any form: prices, payments, credits or points. Everything is free (owner decision).
- Licenses on listings (not chosen). GitHub items show the repo's own license from the GitHub API when there is one.
- Author badges, a market tab on profiles and reputation totals on profiles (not chosen; possible later).
- Downloading files or zips, and storing anything other than text. Code lives in the post (Neon text) or on GitHub.
- Versions or changelogs of listings, replies to reviews, featured or pinned listings, an admin approval queue.
- Searching normal (unlisted) posts. Search is for the market only.

## Anti-goals (a failure even if it "works")
- Ratings that can be gamed: an author rating their own listing, one person counted twice, or a "used" count that grows on every click.
- A listing that shows a high average from one or two ratings.
- Code that mirrors in Hebrew, or loses whitespace or indentation when copied.
- Search that finds nothing for a Hebrew word, or that is slow enough to block the page.
- A market that duplicates content: the same item kept in two places that drift apart. A listing **is** the post (owner decision).

## Constraints
- Same stack and rules as Specs 1 and 2: Render with one Node server, Neon free (1 GB, shared with images and chat), the data-layer boundary, i18n (en and he, Hebrew plurals), tokens, logical CSS and the §9 direction rules.
- Postgres full-text search has no Hebrew dictionary. Search uses **`pg_trgm`** (trigram similarity and `ILIKE`) on Neon, which supports that extension. The cohort is small, so a few hundred listings is the expected size.
- Shiki (already planned for the code viewer, §6.5.4: fine-grained bundle, JS regex engine, loaded only when needed) does the syntax highlighting. No new highlighting package is added.
- Navigation becomes **7 items** with Messages (Spec 2) and Market. At 390 px that gives each phone tab about 55 px. The builder must check 44 px targets and Hebrew labels with the `promptpit-design` skill. If the labels don't fit, the phone tab bar shows icons with labels of 11 px and wraps no label. If that still fails, bring it back to the owner. Do not move items into menus without asking.

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | A listing is a separate object with its own page, linked to the feed by a "published" post | Clear market pages; two objects to keep in step | Not chosen |
| **B** | **A listing is a post with market fields** (a 1:1 `listings` row). The market is a view over these posts | One source of truth, comments and likes reused; post rules limit which posts can be listed | **Chosen by the owner** |

Snippets (owner decision): a **new Code post type**, rather than GitHub links only.

## Product spec

### 1. The Code post type (amends §6.4)
| Type | Required | Optional | Limits |
|---|---|---|---|
| **Code** (new) | code | caption, language, GitHub source URL | code ≤ 20,000 characters, language ≤ 30 (combobox: a list in code + free text), source URL must be `https://github.com/...` or `https://gist.github.com/...` |

- **Card body:** a code block (DM Mono, `dir="ltr"`, never mirrored, highlighted by Shiki when the language is known, plain otherwise). In the feed it is clamped to 12 lines (8 on phones) with "Show all code". On the post page nothing is clamped. Long lines scroll sideways inside the block and never wrap.
- **Action bar:** Like, Comment, **Copy code** (shows **Copied** for 2 s, exact text, no added whitespace). *(As built: on the post page of a listed post the market panel's primary action replaces the action bar's Copy, so the view keeps one violet button; Open live app turns secondary there. In the feed the action bar's Copy stays and counts as a use.)*
- The source URL shows as a one-line attachment: GitHub logo, the path, **Open on GitHub**.
- Composer: a **Code** shortcut and `/compose?type=code`. Tabs are inserted as 2 spaces in the code field. Edit and delete follow §6.4.4.
- **Images** (spec author's call): Code posts take up to 4 screenshots, like Prompt and Link posts (Spec 1). *(As built: 0 to 4; the field is optional.)* They show on the post and in the feed, but not on market listing cards.
- Header verb: "Shared code" *(as built: the existing `post.kind.code`)*.

### 2. Listing a post
- **Which posts can be listed:** Prompt posts, Code posts, and Link posts with a GitHub repo. A post by someone else can never be listed. Only the author lists, edits or removes a listing.
- **Where:** a **List in the market** switch at the bottom of the composer for those types, and in the post's more menu **List in the market**, **Edit listing** and **Remove from the market**. Each opens the listing form (a dialog that pushes a history entry, full screen on phones).
- **Listing fields:**
  - **Title** (required, ≤ 80, direction by the §9 rule);
  - **Category** (required, one of a fixed list in code, i18n): Prompts, Prompt packs, Agent skills, CLAUDE.md and rules, Code snippets, UI components, Templates, Scripts and tools;
  - **Tags** (0–5, each ≤ 24, lowercase, letters (Hebrew or Latin), digits and `-`, suggested from existing tags as you type);
  - **Usage notes** (optional, sanitized Markdown ≤ 2,000): how to use it, which model, setup, an example input.
- **Listing from the composer** (spec author's call): turning the switch on shows the listing fields inline in the composer. **Post** stays disabled until they are valid. The post and the listing are created in **one transaction** (the post create route accepts an optional `listing`). The listing fields are part of the device draft.
- **Templates:** for a project listing, or a Prompt post with an attached repo, the server checks the repo's `is_template` flag through the existing GitHub client (§6.5). If it is a template, the listing shows **Use this template** (`https://github.com/<owner>/<repo>/generate`). Otherwise it shows **Open on GitHub**, which is also where forking happens. The category Templates is offered only for template repos.
- **Removing** from the market keeps the post. Its saves, ratings, reviews and used count are kept but hidden, and come back if it is listed again. Deleting the post deletes the listing and all of these (the existing cascade).
- **While unlisted** (spec author's call): the listing shows only in the author's **My listings**, marked "Not in the market". It is hidden from All, Saved, search, Popular and tag suggestions. Saves, ratings and use events are refused or ignored (`POST use` still returns 204 and records nothing). Alerts already created stay.
- **Editing a listed post** (spec author's call): the post type can't change (§6.4.4). An edit that makes the post ineligible (a Link post's URL no longer a GitHub repo) is refused with "Remove it from the market first". `is_template` is checked again when either the post or the listing is saved. If a repo stops being a template, **Use this template** is replaced by **Open on GitHub** at once. The Templates category stays until the author next edits the listing, when another category must be chosen.
- **Primary action** (spec author's call): Prompt listings use **Copy prompt** (an attached repo shows as the usual secondary attachment, with Use this template when it is one). Code listings use **Copy code**. Project listings use **Use this template**, or else **Open on GitHub**.
- **Feed:** listed posts stay in the feed as before, with a small **In the market** chip (lucide `Store`) and the title above the body. The chip opens the listing.

### 3. Getting the code and the "used" count
- **Copy** (prompt, code), **Open on GitHub** and **Use this template** are the ways to use a listing. The code viewer (§6.5.4) opens for repos, as it does today.
- Opening the code viewer or **View code** from a listing also counts as a use (`via: 'github'`).
- The **used count** is the number of **distinct members** (not the author) who did any of these actions at least once. It is recorded by the server on the first action for each (listing, person) pair, and ignored after that. Copying from the feed card of a listed post counts too.

### 4. Saves, ratings and reviews
- **Save** (lucide `Bookmark`, `aria-pressed`, optimistic like likes): any member except the author. The count shows on the listing. Saved listings are in **Market → Saved**.
- **Rating:** 1–5 stars, one rating for each member, which they can change or remove. The author can't rate. Optional **review** text (≤ 1,000, plain text, direction by the §9 rule) goes with the rating. *(Spec author's call: reviews and usage notes take no @mentions. Mentions stay in captions, comments and chat.)*
- **The average** shows only from **3 ratings** ("4.6" beside "12 ratings"; *as built: no "·" between them*). Below 3 it shows "New" with the count ("2 ratings"). *(Owner decision 2026-12-17: the Popular card shows "New · 2 ratings", and "New" alone with no ratings.)* The **Top rated** sort uses a Bayesian average (prior 3.5 with weight 3), so few ratings can't top the list. The builder may tune the prior, noted in the code.
- **Reviews list** on the listing page: newest first, with avatar, name, stars, text and an "edited" mark. Authors delete their own. The admin can delete any review (as with comments, §6.12). There are no replies to reviews; comments on the post remain the place to talk.
- **Alerts** (amends §6.10): new types **`listing_saved`** (grouped like likes: "Omar and 2 others saved your listing") and **`listing_reviewed`** ("Maya rated your listing ★★★★" plus the first line of the review; not grouped). Each has its own toggle in Settings → Alerts, on by default. There is no alert for your own actions, and no alert for a rating change unless the review text changes.
- **Live updates** (Spec 2): the save count, rating and reviews update through `post.counts`-style events (`listing.changed { postId }`). *(As built: the event names no person and goes to everyone except the actor, so nobody learns who saved or used a listing; the acting tab updates from the answer to its own request. The star rating is a radio group that stays left to right in Hebrew: Right and Up add a star, owner decision 2026-12-17.)*

### 5. The market page
| Route | Screen |
|---|---|
| `/market` | The market. Query: `?q=&category=&tag=&sort=newest\|saved\|used\|rated&tab=all\|saved\|mine` (all are shareable deep links) |
| `/p/:postId` | The listing page for a listed post (see below). There is no separate listing URL, because the listing is the post |

- **Layout:** a search field (type `search`, debounced 300 ms, `dir="auto"`), category chips (horizontal scroll on phones), the sort menu (the same text-button-with-chevron pattern as the feed filter), and tabs **All**, **Saved** and **My listings**. Results are **listing cards**, 10 at a time on scroll.
- **Listing card:** title, category, tags, author avatar and name, the post type icon, a 3-line preview of the prompt or code (DM Mono, LTR) or the repo line, and the counts row: ★ average or "New", saves, used. The card opens `/p/:postId`. **Save** sits on the card.
- **Tag:** tapping a tag anywhere opens `/market?tag=<tag>`.
- **Search** matches the title, tags, usage notes, caption and the prompt or code text. It is case-insensitive and ignores niqqud. It ranks title matches first, then tags, then the rest. Results ignore the sort while `q` is set, unless a sort is chosen explicitly. *(As built: `sort` is optional in the query; with `q` the order is relevance, else newest; a close title match by `word_similarity >= 0.4` comes after a tag match.)*
- **Empty states** with Pit: no listings yet ("Be the first to list something", with a link that opens the composer), no results ("Nothing matches" and **Clear filters**), nothing saved.
- **Listing page** (`/p/:postId` when listed): the normal post page (§6.4.3) with a **market panel** above the body: title, category, tags, ★ rating and count, saves, used, **Save**, and the primary action (**Copy prompt**, **Copy code**, **Use this template** or **Open on GitHub**; one primary per view, §7). Usage notes follow the body. Below the body are two tabs: **Comments** (as today) and **Reviews** (with your own rating form at the top when you aren't the author).

### 6. Navigation and side column (amends §6.1, §6.3)
- **Market** (lucide `Store`) is a navigation item after Messages: Feed, People, Messages, Market, **Post**, Alerts, Profile. See Constraints for the 7-item phone check.
- **Popular in the market** (≥ 1120 px, side column, under Live this week): up to 3 listings with the most saves **made** in the last 30 days, counted from `listing_saves.created_at` (ties go to the newest), each showing the title, author and ★. "See the market" opens `/market?sort=saved`. It is hidden when there are no listings. *(As built: it is filled up with listings with no recent saves, newest first; a row shows the author's first name and the average, or "New · N ratings" under 3 ratings.)*
- The feed filter menu stays as it is (All posts, Prompts, Projects). Code posts appear under All posts. *(Spec author's call: a "Code" filter isn't added, because the owner chose the market as the place to find code.)*

## Technical design

### Data model (amends §8.4)
```ts
type PostBody = ... | { type: 'code'; code: string; language?: string; sourceUrl?: string }
interface Listing {                       // 1:1 with a post; the post's author owns it
  postId: ID; title: string; category: ListingCategory; tags: string[]; notes?: string
  isTemplate?: boolean                    // project listings, from the GitHub API, refreshed on edit
  listedAt: string; unlistedAt?: string; updatedAt: string
  saveCount: number; usedCount: number; ratingCount: number; ratingSum: number   // maintained by the server
}
interface ListingSave   { postId: ID; userId: ID; createdAt: string }              // unique (postId, userId)
interface ListingUse    { postId: ID; userId: ID; firstAt: string; via: 'copy' | 'github' | 'template' }  // unique pair
interface ListingRating { postId: ID; userId: ID; stars: 1|2|3|4|5; review?: string; createdAt: string; editedAt?: string }  // unique pair
Notification.type += 'listing_saved' | 'listing_reviewed'
AlertPrefs        += listing_saved: boolean; listing_reviewed: boolean
```
- `pg_trgm` extension (in a migration) with GIN trigram indexes on `listings.title` and on a generated `search_text` column (title, tags, notes, caption, prompt or code; niqqud stripped with `translate()` in the generated expression). Plus indexes for each sort: `(listed_at)`, `(save_count)`, `(used_count)`, and the Bayesian score expression. *(As built, migration `0007_code_market`: `title_key` and `search_text` are plain columns written by the server in the listing's transaction through `marketSearchText()` and `searchKey` (niqqud folded in JavaScript), with GIN trigram indexes on both; `bayes_score` is the generated column; `market_actions` is the append-only log for the listing and rating limits.)*
- Tags are a `text[]` with a GIN index. Tag suggestions come from `unnest` with counts (small scale).
- `is_seed` on all new tables *(as built: except `market_actions`, a log whose rows go with their person)*. The seed lists about 10 seeded posts (including 3 new Code posts and 1 template repo) with saves, ratings and reviews among seeded people.

### Routes (`/api/data/*`, amends §8.5)
| Route | Notes |
|---|---|
| `GET market?q&category&tag&sort&tab&cursor` | Listing cards (post plus listing plus the viewer's saved and rated state) |
| `GET listings/:id` | *(Added when built.)* The listing with `listed`, `viewerSaved` and `viewerRating`, for the listing page and dialog |
| `PUT / DELETE posts/:id/listing` | Create or update the listing (author, eligible type, zod-validated fields; checks `is_template` for repos) and unlist |
| `PUT / DELETE listings/:id/save` | Idempotent, like likes |
| `PUT / DELETE listings/:id/rating` | `{ stars, review? }`. Not the author |
| `GET listings/:id/ratings?cursor` | Reviews |
| `DELETE listings/:id/ratings/:userId` | Admin delete of a review |
| `POST listings/:id/use { via }` | Records the first use for each person; returns 204 every time |
| `GET market/tags?prefix` | Tag suggestions |
| `GET market/popular` | The side column card |

The Code type joins the existing post create and edit routes. The rate limits of §6.4.4 cover listings, ratings and use events (use: 60/min per person). *(As built: listing writes 10 and ratings 30 per 10 minutes, counted from `market_actions`; uses 60 a minute from an in-memory limiter.)*

### Client (amends §8.3)
- `MarketRepo` in `src/data/` with hooks (`useMarket`, `useListing`, `useSaveListing`, `useRateListing`, `useRecordUse`, `useTagSuggestions`, `usePopularListings`). Saves and ratings are optimistic. Copy and template actions call `recordUse` without waiting.
- Pure rules in `shared/rules/market.ts`: which posts are eligible, tag normalisation, the rating display ("New" under 3), the Bayesian score, and search-text normalisation (niqqud), all unit-tested.

## Testing (§10.3)
- **Unit:** eligibility, tag rules (Hebrew tags, normalisation), rating display and Bayesian ordering, niqqud folding.
- **Route (`*.db.test.ts`):** only the author can list, edit or unlist; an ineligible type is refused; no self-save or self-rating; one rating per person, changeable; a used count that counts distinct people once; unlist and relist keep the counts; the delete cascade; search finds Hebrew and English, with and without niqqud, and title matches rank first; each sort's order; the alerts and their preferences.
- **Component:** Code post (clamp, copy exact text, highlighted and plain), the listing form (validation, tag suggestions, the template category only for template repos), market page states (loading, empty, no results, Saved, My listings), listing card, the rating form, "New" vs average.
- **E2E (phone and desktop, en and he):** post a Code post and list it; find it by a Hebrew tag and by search; save it and rate it as another member (Act as); the alert arrives; Copy code adds 1 used and a second copy doesn't; Use this template opens GitHub's generate URL; the 7-item navigation fits at 390 px in Hebrew.

## Left to the builder
- Visual details of the listing card, market panel and chips within the design system (`promptpit-design`).
- The language list for the Code combobox, and the mapping from language names to Shiki grammars.
- Exact trigram thresholds and ranking weights within the stated order.
- **Check first:** before relying on `pg_trgm` for Hebrew, test on Neon (and the local Postgres 18) that the database locale treats Hebrew letters as word characters for trigram extraction. If it doesn't, fall back to `ILIKE` over the normalised `search_text` (fine at this scale) and say so in the plan. *(Result: the local Postgres 18 extracts Hebrew trigrams, so `MARKET.fuzzy = true` and `word_similarity` is ORed in; `ILIKE` is the matcher either way. The Neon check is an owner step; on failure set `fuzzy` to `false`.)*
- The Bayesian prior (starting at 3.5 with weight 3), noted in the code.
- Migration naming and splitting.
