// The seeded people (SPEC §8.4): sixteen, a mix of English and Hebrew names. They never sign in: no `account` row (so no
// password) and none is an admin. Three have an uploaded avatar (media.ts), the rest initials. Ids are fixed ULID-shaped strings.
import type { Lang } from '../../../shared/domain/lang.ts'

export interface SeedPerson {
  id: string
  /** Lowercase, unique, and valid under handleSchema. */
  handle: string
  name: string
  locale: Lang
  bio: string
}

/**
 * The seed ids. They are ULID-shaped (26 characters of Crockford base32, `01SEED` then a counter) so that a mention token
 * `<@ID>` of a seed person is a token like any other (`shared/rules/mentions.ts` accepts only ULIDs). Fixed, so a second
 * seed run clashes with itself and inserts nothing.
 */
const seedId = (n: number) => `01SEED${'0'.repeat(18)}${String(n).padStart(2, '0')}`
export const U = {
  maya: seedId(1),
  dana: seedId(2),
  omar: seedId(3),
  yael: seedId(4),
  noam: seedId(5),
  liam: seedId(6),
  tamar: seedId(7),
  priya: seedId(8),
  itai: seedId(9),
  sofia: seedId(10),
  eli: seedId(11),
  chen: seedId(12),
  shira: seedId(13),
  jonas: seedId(14),
  hila: seedId(15),
  ben: seedId(16),
} as const

/** The regular student used for local demos: friends, requests and alerts are seeded around this person. */
export const DEMO_USER_ID = U.dana

/** `.invalid` is reserved (RFC 2606): nothing can ever be delivered there. */
export const SEED_EMAIL_DOMAIN = 'seed.promptpit.invalid'
export const seedEmail = (handle: string) => `${handle}@${SEED_EMAIL_DOMAIN}`

export const SEED_USERS: readonly SeedPerson[] = [
  { id: U.maya, handle: 'maya-rosen', name: 'Maya Rosen', locale: 'en', bio: 'Frontend dev in training. I collect prompts that make Claude explain things slowly.' },
  { id: U.dana, handle: 'dana-levi', name: 'Dana Levi', locale: 'en', bio: 'Second cohort. Building a recipe app with way too many features.' },
  { id: U.omar, handle: 'omar-haddad', name: 'Omar Haddad', locale: 'en', bio: 'Backend person learning to love CSS. Postgres first, opinions later.' },
  { id: U.yael, handle: 'yael-cohen', name: 'יעל כהן', locale: 'he', bio: 'מפתחת בתהליך הכשרה. אוהבת פרומפטים קצרים ובדיקות ארוכות.' },
  { id: U.noam, handle: 'noam-barak', name: 'נועם ברק', locale: 'he', bio: 'בונה כלים קטנים שחוסכים לי זמן. הפרויקט האחרון: בוט לסיכום פגישות.' },
  { id: U.liam, handle: 'liam-oconnor', name: "Liam O'Connor", locale: 'en', bio: 'Career switcher, ex-chef. I still prep everything before I start coding.' },
  { id: U.tamar, handle: 'tamar-aviv', name: 'תמר אביב', locale: 'he', bio: 'מעצבת שלומדת קוד. מחפשת פרומפטים שמסבירים עיצוב ל-AI.' },
  { id: U.priya, handle: 'priya-n', name: 'Priya Natarajan', locale: 'en', bio: 'Data analyst, now shipping small web apps. Reviews every diff twice.' },
  { id: U.itai, handle: 'itai-sharon', name: 'איתי שרון', locale: 'he', bio: 'מפתח פול-סטאק. אם זה עובד בלי לקרוא את הקוד, אני חשדן.' },
  { id: U.sofia, handle: 'sofia-alvarez', name: 'Sofia Alvarez', locale: 'en', bio: 'Product designer who ships. Prompts, wireframes and strong coffee.' },
  { id: U.eli, handle: 'eli-mizrahi', name: 'אלי מזרחי', locale: 'he', bio: 'עובד במשרה מלאה ולומד בלילות. כל דקה של קוד חשובה.' },
  { id: U.chen, handle: 'chen-wei', name: 'Chen Wei', locale: 'en', bio: 'Systems nerd. Currently teaching an assistant to write migrations.' },
  { id: U.shira, handle: 'shira-golan', name: 'שירה גולן', locale: 'he', bio: 'אוהבת סרטונים קצרים שמסבירים רעיון אחד. מעלה כאן את הטובים.' },
  { id: U.jonas, handle: 'jonas-becker', name: 'Jonas Becker', locale: 'en', bio: 'Accessibility advocate. If it does not work with a keyboard, it does not work.' },
  { id: U.hila, handle: 'hila-friedman', name: 'הילה פרידמן', locale: 'he', bio: 'מורה לשעבר, מפתחת מהיום. מסבירה לבינה מלאכותית כמו לכיתה ז׳.' },
  { id: U.ben, handle: 'ben-carter', name: 'Ben Carter', locale: 'en', bio: 'Open source tinkerer. Small PRs, clear commit messages.' },
]
