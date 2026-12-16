// The seeded posts (SPEC §8.4, IM-spec Seed, MK-spec Seed): 46, oldest first, spread over the 21 days before `now`. 36 without images:
// text, video (YouTube and Vimeo links), link and prompt, in English and Hebrew, some mixed. Six with images (IMAGE_ENTRIES,
// left out when the seed has no blob store): two prompt posts with an output screenshot, two link posts with an app
// screenshot, an Image post with three pictures and one with an animated GIF; two captions mention seeded people. Includes the long
// content the layout must survive (a 300-character unbroken URL and a 6,000-character prompt, PLAN Review focus 2) and
// prompt and link posts carrying a RepoRef with a snapshot. Four more (MARKET_ENTRIES, MK.16): three Code posts and a link to a GitHub
// template repository, all listed in the market (market.ts). Ids are fixed strings.
import type { NewPostInput, PostImage } from '../../../shared/domain/types.ts'
import { SEED_IMAGE } from './media.ts'
import { repoRef, SEED_TEMPLATE_REPO } from './repos.ts'
import { U } from './users.ts'

export interface SeedPost {
  id: string
  authorId: string
  /** Hours before `now`. */
  ago: number
  input: NewPostInput
}

const FETCHED = '2026-12-07T15:20:00.000Z'

/** A 6,000-character prompt of numbered rules: realistic enough to scroll, long enough to catch layout bugs. */
export function longPrompt(): string {
  const head = 'You are a meticulous senior engineer pairing with a junior developer on a TypeScript web app. Follow every rule below, in order.\n\n'
  const rules = [
    'Ask one clarifying question if the request is ambiguous; otherwise start immediately.',
    'Prefer small, reviewable changes over a rewrite, and say which files you will touch before touching them.',
    'Write the failing test first, show it failing, then write the code that makes it pass.',
    'Never invent an API. If you are unsure a function exists, say so and point to where to check the docs.',
    'Name things after what they mean in the product, not after how they are implemented.',
    'Explain each trade-off in one sentence and recommend one option instead of listing five.',
    'Keep user-facing text out of the code: every string goes through the translation files.',
    'Handle the empty, loading, error and offline states before polishing the happy path.',
    'When you finish, list what you verified and what you did not, so nobody has to guess.',
  ]
  let text = head
  let n = 1
  while (text.length < 6000) {
    for (const rule of rules) {
      text += `Rule ${n}. ${rule}\n`
      n += 1
    }
  }
  return text.slice(0, 6000)
}

/** A 300-character URL with no break opportunity: a long tracking path, as pasted from an email or a dashboard. */
export function longUrl(): string {
  const prefix = 'https://example.com/share/'
  return (prefix + 'Zm9vYmFyYmF6cXV4'.repeat(40)).slice(0, 300)
}

const MAYA = U.maya
const DANA = U.dana
const OMAR = U.omar
const YAEL = U.yael
const NOAM = U.noam
const LIAM = U.liam
const TAMAR = U.tamar
const PRIYA = U.priya
const ITAI = U.itai
const SOFIA = U.sofia
const ELI = U.eli
const CHEN = U.chen
const SHIRA = U.shira
const JONAS = U.jonas
const HILA = U.hila
const BEN = U.ben

/** Dana's prompt post: the post her unread like and comment alerts are about. */
export const DANA_ALERT_POST = 'p-26'

const text = (caption: string): NewPostInput => ({ type: 'text', caption })

/** A mention token as it is stored in a caption or comment: `<@USER_ID>`. */
export const mention = (userId: string): string => `<@${userId}>`

const prompt = (
  caption: string | undefined,
  promptText: string,
  extra: { model?: string; output?: string; repo?: string; images?: PostImage[] } = {},
): NewPostInput => ({
  type: 'prompt',
  ...(caption ? { caption } : {}),
  prompt: promptText,
  ...(extra.model ? { model: extra.model } : {}),
  ...(extra.output ? { output: extra.output } : {}),
  ...(extra.repo ? { repo: repoRef(extra.repo) } : {}),
  ...(extra.images ? { images: extra.images } : {}),
})

const youtube = (caption: string, id: string): NewPostInput => ({
  type: 'video',
  caption,
  video: { source: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` },
})

const vimeo = (caption: string, id: string): NewPostInput => ({
  type: 'video',
  caption,
  video: { source: 'vimeo', id, url: `https://vimeo.com/${id}` },
})

const link = (
  caption: string,
  url: string,
  preview?: { title: string; description: string; siteName: string },
  repo?: string,
  images?: PostImage[],
): NewPostInput => ({
  type: 'link',
  caption,
  url,
  ...(preview ? { preview: { url, ...preview, fetchedAt: FETCHED } } : {}),
  ...(repo ? { repo: repoRef(repo) } : {}),
  ...(images ? { images } : {}),
})

// Oldest first. The 36 entries are spread evenly over the 21 days (see `agoFor`).
const ENTRIES: Array<[id: string, authorId: string, input: NewPostInput]> = [
  ['p-01', MAYA, prompt('My go-to review prompt. It finds real bugs about one time in three, which is plenty.', 'Review this diff like a strict senior engineer. List bugs, race conditions and missing tests, ordered by severity. End with a one-line verdict: ship, fix first, or rethink.', { model: 'Claude Sonnet', output: '1. High: the retry loop never resets `attempts`, so the second failure waits forever.\n2. Medium: no test covers an empty response body.\n3. Low: `data` is shadowed in the catch block.\nVerdict: fix first.' })],
  ['p-02', OMAR, text('Day 12 of the course: I finally understood why my fetch was running twice. Strict mode in dev. Do not panic, it is on purpose.')],
  ['p-03', YAEL, prompt('הפרומפט הזה עזר לי להבין שגיאות טייפסקריפט בלי להעתיק תשובות עיוור', 'Explain this TypeScript error in plain language, then show the smallest change that fixes it and explain why that change is safe. Do not rewrite the whole file.', { model: 'Claude Sonnet', output: 'The error says `string | undefined` cannot be passed where `string` is required. Add a check before the call: `if (!name) return`. It is safe because the function already stops when there is no name.' })],
  ['p-04', PRIYA, youtube('The very first video ever uploaded. 19 seconds, and a good reminder that content does not have to be polished.', 'jNQXAC9IVRw')],
  ['p-05', NOAM, text('סיימתי את הפרויקט הראשון שלי עם בינה מלאכותית. הלקח הגדול: לכתוב את הבדיקה לפני שמבקשים את הקוד. זה חוסך חצי מהתיקונים.')],
  ['p-06', JONAS, link('The best CSS grid reference I know. Bookmark it before your next layout.', 'https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout', { title: 'CSS grid layout - CSS | MDN', description: 'CSS grid layout excels at dividing a page into major regions or defining the relationship in terms of size, position, and layer.', siteName: 'MDN Web Docs' })],
  ['p-07', SOFIA, prompt('Turning a vague idea into a spec. I paste the output straight into the repo README.', 'I want to build a small app that helps people split a restaurant bill. Interview me with one question at a time until you can write a one-page spec: users, core flow, edge cases and what is out of scope.', { model: 'Claude Opus' })],
  ['p-08', ELI, text('לומד בלילות אחרי העבודה. השבוע הצלחתי לפרוס אתר ראשון. אין הרגשה כזאת. תודה לכל מי שענה לי כאן.')],
  ['p-09', DANA, text('Cooking app update: recipes can now be scaled for 2, 4 or 6 people. The math was easy, the fractions were not.')],
  ['p-10', SHIRA, vimeo('סרטון קצר שמסביר את הנגן החדש של Vimeo. מושלם לפני שמטמיעים וידאו באתר.', '76979871')],
  ['p-11', YAEL, link('המדריך הרשמי של Vite. קצר, ברור, ושווה קריאה מלאה פעם אחת.', 'https://vite.dev/guide/', { title: 'Getting Started | Vite', description: 'Next Generation Frontend Tooling', siteName: 'Vite' })],
  ['p-12', LIAM, prompt('Mise en place for code: I ask for the plan first, then the code.', 'Before writing any code, give me a numbered plan for this feature: files to change, the order, and one test per step. Wait for me to say "go" before you write anything.', { model: 'Claude Sonnet' })],
  ['p-13', TAMAR, text('מישהו כאן ניסה לתת ל-AI צילום מסך של עיצוב ולבקש קומפוננטה? אצלי זה יוצא קרוב, אבל הריווחים תמיד קצת לא נכונים.')],
  ['p-14', DANA, link('Looked through the MDN DOM examples for my recipe timer. The countdown one saved me an afternoon.', 'https://github.com/mdn/dom-examples', undefined, 'mdn/dom-examples')],
  ['p-15', CHEN, prompt('Migrations are where assistants get dangerous, so I make them show the rollback too.', 'Write a Postgres migration that adds a nullable `archived_at timestamptz` column to `posts`. Show the up and the down SQL, explain the lock each statement takes, and flag anything that could block writes.', { model: 'Claude Opus', output: 'up: ALTER TABLE posts ADD COLUMN archived_at timestamptz;\ndown: ALTER TABLE posts DROP COLUMN archived_at;\nAdding a nullable column without a default takes a brief ACCESS EXCLUSIVE lock and does not rewrite the table.' })],
  ['p-16', CHEN, youtube('A classic, for the days when the build is red and morale is low.', 'dQw4w9WgXcQ')],
  ['p-17', LIAM, text('Reminder to myself: commit before asking the assistant to refactor. I learned that the hard way this week.')],
  ['p-18', HILA, prompt('כשאני צריכה להבין קוד של מישהו אחר, אני מבקשת הסבר כמו לכיתה ז׳', 'Explain this function to a 12-year-old: what goes in, what comes out and what could go wrong. Use one everyday analogy. Then list three questions I should ask the author.', { model: 'Claude Sonnet' })],
  ['p-19', OMAR, link('Vite is the reason my dev server starts before my coffee is ready.', 'https://github.com/vitejs/vite', undefined, 'vitejs/vite')],
  ['p-20', MAYA, link('Found this in an old email. Does anyone know how to stop long links from breaking the layout on phones?', longUrl())],
  ['p-21', ITAI, prompt('פרומפט לבדיקת נגישות. הוא מצא לי שלוש בעיות שלא ראיתי', 'Audit this React component for accessibility: roles, labels, focus order, keyboard use and color contrast. For each issue give the WCAG criterion, a one-line fix and a code snippet.', { model: 'Claude Sonnet' })],
  ['p-22', HILA, text('שיעור מהכיתה: הסבר טוב הוא כזה שאפשר לשאול עליו שאלה טיפשית. הפרומפטים הכי טובים שלי נראים בדיוק כך.')],
  ['p-23', JONAS, vimeo('Big Buck Bunny, in case you need a test video that is not a cat.', '1084537')],
  ['p-24', ITAI, link('הרפוזיטורי הכי ותיק שיש. כל מי שלומד גיט צריך להסתכל עליו פעם אחת.', 'https://github.com/octocat/Hello-World', undefined, 'octocat/Hello-World')],
  ['p-25', BEN, prompt(undefined, 'Write a conventional-commit message for this diff. Subject under 60 characters, imperative mood, and a body that explains why, not what.', { model: 'Claude Sonnet', output: 'fix(feed): stop the cursor from skipping posts with equal timestamps\n\nPosts created in the same millisecond shared a cursor, so the second page dropped one. Sort by (created_at, id) and compare both.' })],
  [DANA_ALERT_POST, DANA, prompt('How I make the assistant scale a recipe without breaking the units.', 'Scale this recipe from 4 servings to 6. Keep metric units, round to practical kitchen amounts (no 0.37 eggs), and put the changed amounts in bold. Return a table with the original and the new amount.', { model: 'Claude Sonnet', output: '| Ingredient | 4 servings | 6 servings |\n|---|---|---|\n| Flour | 300 g | **450 g** |\n| Eggs | 2 | **3** |\n| Milk | 250 ml | **375 ml** |' })],
  ['p-27', SOFIA, text('Design tip that also works for prompts: show one example of the output you want. One good example beats three paragraphs of adjectives.')],
  ['p-28', NOAM, prompt('בוט סיכום פגישות: זה הפרומפט שהגעתי אליו אחרי עשר גרסאות', 'Summarize these meeting notes in three sections: decisions, open questions and action items with an owner and a date. Keep each item to one line. If a date is missing, write "no date" instead of guessing.', { model: 'Claude Opus' })],
  ['p-29', BEN, text(`Small PRs are underrated. Mine went from 600 changed lines to 80, and the review took ten minutes instead of two days. Thanks ${mention(CHEN)} for the review.`)],
  ['p-30', SOFIA, link('Partial indexes explained properly. Useful for the "only unread" queries in my notifications table.', 'https://www.postgresql.org/docs/current/indexes-partial.html', { title: 'PostgreSQL: Documentation: Partial Indexes', description: 'A partial index is an index built over a subset of a table; the subset is defined by a conditional expression.', siteName: 'PostgreSQL Documentation' })],
  ['p-31', LIAM, prompt('Reading a big framework repo with an assistant: start with the folder map, not the code.', 'Here is the folder structure of a large open-source repo. Explain what each top-level folder is for, where a request enters the system and which three files I should read first. Do not guess about files you cannot see.', { model: 'Claude Sonnet', repo: 'vercel/next.js' })],
  ['p-32', TAMAR, prompt('מבקשת מה-AI להסביר החלטות עיצוב במקום רק לכתוב CSS', 'Look at this component and explain the spacing, hierarchy and color decisions as a designer would. Then suggest two small CSS changes that improve the visual hierarchy without adding new colors.', { model: 'Claude Sonnet' })],
  ['p-33', ELI, text('אחרי חודש של לימוד בלילות: הבנתי שהכי חשוב זה לא כמה שעות, אלא שכל יום קורה משהו קטן. היום זה היה כפתור שעובד.')],
  ['p-34', NOAM, link('דוגמאות Web Audio מעולות. השתמשתי בהן כדי להוסיף צליל לבוט שלי.', 'https://github.com/mdn/webaudio-examples', undefined, 'mdn/webaudio-examples')],
  ['p-35', JONAS, prompt('The long one: my full pairing rules, saved as a custom instruction. Scroll, do not skim.', longPrompt(), { model: 'Claude Opus' })],
  ['p-36', PRIYA, prompt('Quick one for anyone writing their first README.', 'Write a README for this project with: a one-sentence pitch, how to run it in three commands, a short "how it works" section and what I would improve next. Keep it under 150 words.', { model: 'Claude Sonnet', repo: 'mdn/dom-examples' })],
]

// The posts with images. Fixed ages (hours before `now`), so adding one never moves the others.
const IMAGE_ENTRIES: Array<[id: string, authorId: string, ago: number, input: NewPostInput]> = [
  ['p-37', SOFIA, 160, prompt(`The output of my spec-interview prompt, ending in a table. Thanks ${mention(MAYA)} for the nudge to ask for one.`, 'Interview me one question at a time until you can write a one-page spec. End with a table: feature, user, priority.', {
    model: 'Claude Opus',
    images: [{ mediaId: SEED_IMAGE.outTable, alt: 'A table with four rows: the first column has short labels, the third one has highlighted values.' }],
  })],
  ['p-38', TAMAR, 120, prompt('הפרומפט הזה מחזיר קוד מסודר עם הערות. צילום מסך של התוצאה', 'Refactor this function into smaller ones. Show the result as one code block and add a one-line comment above each new function.', {
    model: 'Claude Sonnet',
    images: [{ mediaId: SEED_IMAGE.outCode, alt: 'צילום מסך של קוד על רקע כהה, בשורות עם הזחה ובצבעים שונים.' }],
  })],
  ['p-39', JONAS, 92, link('The card grid of my recipe app, built with the patterns from this repo. Keyboard focus is visible on every card.', 'https://github.com/mdn/dom-examples', undefined, 'mdn/dom-examples', [
    { mediaId: SEED_IMAGE.appRecipes, alt: 'An app with a side menu and a grid of six cards, each with a colored picture, two lines of text and a button.' },
  ])],
  ['p-40', LIAM, 64, link('The timer screen of my cooking project, running on Vite.', 'https://github.com/vitejs/vite', undefined, 'vitejs/vite', [
    { mediaId: SEED_IMAGE.appTimer, alt: 'A countdown timer: a large ring around the time, with three buttons below.' },
  ])],
  ['p-41', HILA, 36, {
    type: 'image',
    caption: `תמונות מהמפגש הראשון. ${mention(U.dana)} ו-${mention(YAEL)} היו שם, ותודה על הרעיון.`,
    images: [
      { mediaId: SEED_IMAGE.photoDay, alt: 'איור של הרים ירוקים ושמש צהובה ביום בהיר.' },
      { mediaId: SEED_IMAGE.photoDusk, alt: 'איור של הרים בסגול ושמש כתומה בשקיעה.' },
      { mediaId: SEED_IMAGE.photoNight, alt: 'איור של הרים בלילה, עם כוכבים וירח.' },
    ],
  }],
  ['p-42', BEN, 14, {
    type: 'image',
    caption: 'A bar chart that fills in, made for the stats page of my side project.',
    images: [{ mediaId: SEED_IMAGE.gifChart, alt: 'An animated bar chart: six bars grow one after another.' }],
  }],
]

// The posts the market seed adds (MK.16): three Code posts and a link to a template repository. Fixed ages, so adding one never moves
// the others; whole and half hours that no other seed post uses. They have no images.
const MARKET_ENTRIES: Array<[id: string, authorId: string, ago: number, input: NewPostInput]> = [
  ['p-43', OMAR, 110.5, {
    type: 'code',
    caption: 'The hook I put in front of every search box. The request fires 300 ms after the last keystroke.',
    language: 'TypeScript',
    code: [
      "import { useEffect, useState } from 'react'",
      '',
      'export function useDebouncedValue<T>(value: T, delayMs = 300): T {',
      '\tconst [debounced, setDebounced] = useState(value)',
      '\tuseEffect(() => {',
      '\t\tconst timer = setTimeout(() => setDebounced(value), delayMs)',
      '\t\treturn () => clearTimeout(timer)',
      '\t}, [value, delayMs])',
      '\treturn debounced',
      '}',
      '',
    ].join('\n'),
  }],
  ['p-44', TAMAR, 78.5, {
    type: 'code',
    caption: 'כרטיס שנראה נכון גם בעברית וגם באנגלית, בלי שורה אחת של left או right.',
    language: 'CSS',
    code: [
      '/* כרטיס שמתאים לעברית ולאנגלית: מאפיינים לוגיים בלבד */',
      '.card {',
      '  display: grid;',
      '  gap: 0.75rem;',
      '  padding-block: 0.75rem;',
      '  padding-inline: 1rem;',
      '  border-inline-start: 4px solid var(--brand);',
      '  text-align: start;',
      '}',
      '',
      '.card__icon {',
      '  /* האייקון תמיד בתחילת השורה */',
      '  margin-inline-end: 0.5rem;',
      '}',
      '',
    ].join('\n'),
  }],
  ['p-45', BEN, 52.5, {
    type: 'code',
    caption: 'Friday cleanup: delete every local branch that is already merged into main.',
    language: 'Bash',
    code: [
      '#!/usr/bin/env bash',
      '# Delete local branches that are already merged into main.',
      'set -euo pipefail',
      '',
      'git fetch --prune',
      'git branch --merged main \\',
      "  | grep -v -E '^\\*|^\\s*(main|master)$' \\",
      '  | xargs -r git branch -d',
      '',
    ].join('\n'),
  }],
  ['p-46', ITAI, 27.5, {
    type: 'link',
    caption: 'תבנית מצוינת להתחלת GitHub Action ב-TypeScript: בדיקות, לינט ופריסה כבר מוכנים.',
    url: SEED_TEMPLATE_REPO.url,
    repo: SEED_TEMPLATE_REPO,
  }],
]

const FIRST_AGO = 500 // hours before `now` for the oldest post (just under 21 days)
const LAST_AGO = 5

/** Evenly spaced over the window, oldest first, rounded to whole hours. */
const agoFor = (index: number) => Math.round(FIRST_AGO - ((FIRST_AGO - LAST_AGO) * index) / (ENTRIES.length - 1))

export const SEED_POSTS: readonly SeedPost[] = [
  ...ENTRIES.map(([id, authorId, input], index) => ({ id, authorId, ago: agoFor(index), input })),
  ...IMAGE_ENTRIES.map(([id, authorId, ago, input]) => ({ id, authorId, ago, input })),
  ...MARKET_ENTRIES.map(([id, authorId, ago, input]) => ({ id, authorId, ago, input })),
].sort((a, b) => b.ago - a.ago) // oldest first

/** The ids of the posts with images: the seed leaves them out (with their likes and comments) when it has no blob store. */
export const IMAGE_POST_IDS: ReadonlySet<string> = new Set(IMAGE_ENTRIES.map(([id]) => id))
