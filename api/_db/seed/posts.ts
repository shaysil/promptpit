// The seeded posts (SPEC §8.4): 36, oldest first, spread over the 21 days before `now`. Every type but image (there are
// none): text, video (YouTube and Vimeo links), link and prompt, in English and Hebrew, some mixed. Includes the long
// content the layout must survive (a 300-character unbroken URL and a 6,000-character prompt, PLAN Review focus 2) and
// prompt and link posts carrying a RepoRef with a snapshot. Ids are fixed strings.
import type { NewPostInput } from '../../../shared/domain/types.ts'
import { repoRef } from './repos.ts'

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

const MAYA = 'u-maya'
const DANA = 'u-dana'
const OMAR = 'u-omar'
const YAEL = 'u-yael'
const NOAM = 'u-noam'
const LIAM = 'u-liam'
const TAMAR = 'u-tamar'
const PRIYA = 'u-priya'
const ITAI = 'u-itai'
const SOFIA = 'u-sofia'
const ELI = 'u-eli'
const CHEN = 'u-chen'
const SHIRA = 'u-shira'
const JONAS = 'u-jonas'
const HILA = 'u-hila'
const BEN = 'u-ben'

/** Dana's prompt post: the post her unread like and comment alerts are about. */
export const DANA_ALERT_POST = 'p-26'

const text = (caption: string): NewPostInput => ({ type: 'text', caption })

const prompt = (
  caption: string | undefined,
  promptText: string,
  extra: { model?: string; output?: string; repo?: string } = {},
): NewPostInput => ({
  type: 'prompt',
  ...(caption ? { caption } : {}),
  prompt: promptText,
  ...(extra.model ? { model: extra.model } : {}),
  ...(extra.output ? { output: extra.output } : {}),
  ...(extra.repo ? { repo: repoRef(extra.repo) } : {}),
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
): NewPostInput => ({
  type: 'link',
  caption,
  url,
  ...(preview ? { preview: { url, ...preview, fetchedAt: FETCHED } } : {}),
  ...(repo ? { repo: repoRef(repo) } : {}),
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
  ['p-29', BEN, text('Small PRs are underrated. Mine went from 600 changed lines to 80, and the review took ten minutes instead of two days.')],
  ['p-30', SOFIA, link('Partial indexes explained properly. Useful for the "only unread" queries in my notifications table.', 'https://www.postgresql.org/docs/current/indexes-partial.html', { title: 'PostgreSQL: Documentation: Partial Indexes', description: 'A partial index is an index built over a subset of a table; the subset is defined by a conditional expression.', siteName: 'PostgreSQL Documentation' })],
  ['p-31', LIAM, prompt('Reading a big framework repo with an assistant: start with the folder map, not the code.', 'Here is the folder structure of a large open-source repo. Explain what each top-level folder is for, where a request enters the system and which three files I should read first. Do not guess about files you cannot see.', { model: 'Claude Sonnet', repo: 'vercel/next.js' })],
  ['p-32', TAMAR, prompt('מבקשת מה-AI להסביר החלטות עיצוב במקום רק לכתוב CSS', 'Look at this component and explain the spacing, hierarchy and color decisions as a designer would. Then suggest two small CSS changes that improve the visual hierarchy without adding new colors.', { model: 'Claude Sonnet' })],
  ['p-33', ELI, text('אחרי חודש של לימוד בלילות: הבנתי שהכי חשוב זה לא כמה שעות, אלא שכל יום קורה משהו קטן. היום זה היה כפתור שעובד.')],
  ['p-34', NOAM, link('דוגמאות Web Audio מעולות. השתמשתי בהן כדי להוסיף צליל לבוט שלי.', 'https://github.com/mdn/webaudio-examples', undefined, 'mdn/webaudio-examples')],
  ['p-35', JONAS, prompt('The long one: my full pairing rules, saved as a custom instruction. Scroll, do not skim.', longPrompt(), { model: 'Claude Opus' })],
  ['p-36', PRIYA, prompt('Quick one for anyone writing their first README.', 'Write a README for this project with: a one-sentence pitch, how to run it in three commands, a short "how it works" section and what I would improve next. Keep it under 150 words.', { model: 'Claude Sonnet', repo: 'mdn/dom-examples' })],
]

const FIRST_AGO = 500 // hours before `now` for the oldest post (just under 21 days)
const LAST_AGO = 5

/** Evenly spaced over the window, oldest first, rounded to whole hours. */
const agoFor = (index: number) => Math.round(FIRST_AGO - ((FIRST_AGO - LAST_AGO) * index) / (ENTRIES.length - 1))

export const SEED_POSTS: readonly SeedPost[] = ENTRIES.map(([id, authorId, input], index) => ({
  id,
  authorId,
  ago: agoFor(index),
  input,
}))
