// The seeded people (SPEC §8.4): sixteen, a mix of English and Hebrew names. They never sign in: no `account` row (so no
// password), no GitHub username (initials avatars) and none is an admin. Ids are fixed strings.
import type { Lang } from '../../../shared/domain/lang.ts'

export interface SeedPerson {
  id: string
  /** Lowercase, unique, and valid under handleSchema. */
  handle: string
  name: string
  locale: Lang
  bio: string
}

/** The regular student used for local demos: friends, requests and alerts are seeded around this person. */
export const DEMO_USER_ID = 'u-dana'

/** `.invalid` is reserved (RFC 2606): nothing can ever be delivered there. */
export const SEED_EMAIL_DOMAIN = 'seed.promptpit.invalid'
export const seedEmail = (handle: string) => `${handle}@${SEED_EMAIL_DOMAIN}`

export const SEED_USERS: readonly SeedPerson[] = [
  { id: 'u-maya', handle: 'maya-rosen', name: 'Maya Rosen', locale: 'en', bio: 'Frontend dev in training. I collect prompts that make Claude explain things slowly.' },
  { id: 'u-dana', handle: 'dana-levi', name: 'Dana Levi', locale: 'en', bio: 'Second cohort. Building a recipe app with way too many features.' },
  { id: 'u-omar', handle: 'omar-haddad', name: 'Omar Haddad', locale: 'en', bio: 'Backend person learning to love CSS. Postgres first, opinions later.' },
  { id: 'u-yael', handle: 'yael-cohen', name: 'יעל כהן', locale: 'he', bio: 'מפתחת בתהליך הכשרה. אוהבת פרומפטים קצרים ובדיקות ארוכות.' },
  { id: 'u-noam', handle: 'noam-barak', name: 'נועם ברק', locale: 'he', bio: 'בונה כלים קטנים שחוסכים לי זמן. הפרויקט האחרון: בוט לסיכום פגישות.' },
  { id: 'u-liam', handle: 'liam-oconnor', name: "Liam O'Connor", locale: 'en', bio: 'Career switcher, ex-chef. I still prep everything before I start coding.' },
  { id: 'u-tamar', handle: 'tamar-aviv', name: 'תמר אביב', locale: 'he', bio: 'מעצבת שלומדת קוד. מחפשת פרומפטים שמסבירים עיצוב ל-AI.' },
  { id: 'u-priya', handle: 'priya-n', name: 'Priya Natarajan', locale: 'en', bio: 'Data analyst, now shipping small web apps. Reviews every diff twice.' },
  { id: 'u-itai', handle: 'itai-sharon', name: 'איתי שרון', locale: 'he', bio: 'מפתח פול-סטאק. אם זה עובד בלי לקרוא את הקוד, אני חשדן.' },
  { id: 'u-sofia', handle: 'sofia-alvarez', name: 'Sofia Alvarez', locale: 'en', bio: 'Product designer who ships. Prompts, wireframes and strong coffee.' },
  { id: 'u-eli', handle: 'eli-mizrahi', name: 'אלי מזרחי', locale: 'he', bio: 'עובד במשרה מלאה ולומד בלילות. כל דקה של קוד חשובה.' },
  { id: 'u-chen', handle: 'chen-wei', name: 'Chen Wei', locale: 'en', bio: 'Systems nerd. Currently teaching an assistant to write migrations.' },
  { id: 'u-shira', handle: 'shira-golan', name: 'שירה גולן', locale: 'he', bio: 'אוהבת סרטונים קצרים שמסבירים רעיון אחד. מעלה כאן את הטובים.' },
  { id: 'u-jonas', handle: 'jonas-becker', name: 'Jonas Becker', locale: 'en', bio: 'Accessibility advocate. If it does not work with a keyboard, it does not work.' },
  { id: 'u-hila', handle: 'hila-friedman', name: 'הילה פרידמן', locale: 'he', bio: 'מורה לשעבר, מפתחת מהיום. מסבירה לבינה מלאכותית כמו לכיתה ז׳.' },
  { id: 'u-ben', handle: 'ben-carter', name: 'Ben Carter', locale: 'en', bio: 'Open source tinkerer. Small PRs, clear commit messages.' },
]
