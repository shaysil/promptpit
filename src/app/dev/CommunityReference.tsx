// Dev-gallery reference pieces for the Community look (SPEC §7, docs/design/COMMUNITY-LOOK.md, static preview
// .verify/feed-preview-community.html): token swatches with contrast labels, both fonts, the avatar grid, and the static
// pieces (the post card with its violet prompt bubble, output bubble, repo card and actions row; the composer card;
// underlined tabs with the filter pill; the Live story circles) in light and dark, LTR and RTL, at phone and desktop
// width. This is the reference the M3 post card and feed implement. Literal English demo labels are allowed here (SPEC §9 exception for src/app/dev); the shared
// components rendered here (PromptBubble) still use i18n, and each RTL frame renders them in Hebrew.
import { useMemo, type ReactNode } from 'react'
import { ChevronDownIcon, HeartIcon, MessageCircleIcon, StarIcon } from 'lucide-react'
import { I18nextProvider } from 'react-i18next'
import { TINTS, tintFor, type Tint } from '@shared/rules/avatar.ts'
import { Avatar } from '@/components/Avatar'
import { FilterPill } from '@/components/FilterPill'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LiveTile } from '@/features/live/LiveTile'
import { OutputBubble } from '@/features/post-card/OutputBubble'
import { PromptBubble } from '@/features/post-card/PromptBubble'
import { i18n } from '@/i18n'
import { TINT_BG } from '@/lib/tints'
import { cn } from '@/lib/utils'

// ---------------------------------------------------------------------------------------------------------------------
// Color tokens

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

/** WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

type TokenKey =
  | 'page'
  | 'bg'
  | 'panel'
  | 'surface'
  | 'ink'
  | 'muted'
  | 'line'
  | 'line-strong'
  | 'brand'
  | 'brand-foreground'
  | 'brand-text'
  | 'brand-soft'
  | 'unread'
  | 'success'
  | 'danger'
  | 'focus'
  | 'tint-butter'
  | 'tint-sky'
  | 'tint-mint'
  | 'tint-blush'
  | 'on-tint'

interface Check {
  /** The foreground token drawn on this row's colour. */
  fg: TokenKey
  /** 4.5 for text (the default), 3 for non-text indicators. */
  min?: number
}

interface TokenRow {
  key: TokenKey
  light: string
  dark: string
  use: string
  /** Foregrounds that sit on this colour, with their contrast. */
  on?: Check[]
}

const TEXT_ON_PAGE: Check[] = [
  { fg: 'ink' },
  { fg: 'muted' },
  { fg: 'brand-text' },
  { fg: 'danger' },
  { fg: 'success' },
  { fg: 'focus', min: 3 },
]

/** The values of SPEC §7.1 (src/design/tokens.css); UiGallery.test.tsx checks them against the stylesheet. */
export const TOKENS: TokenRow[] = [
  { key: 'page', light: '#f7f8fa', dark: '#121216', use: 'Page behind the cards', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }, { fg: 'danger' }, { fg: 'focus', min: 3 }] },
  { key: 'bg', light: '#ffffff', dark: '#1c1c22', use: 'Cards, inputs, sheets', on: TEXT_ON_PAGE },
  { key: 'panel', light: '#ffffff', dark: '#1c1c22', use: 'Bars, tab bar' },
  { key: 'surface', light: '#f7f8fa', dark: '#24242c', use: 'Output bubble, repo card, inactive chips', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'ink', light: '#212121', dark: '#ededf0', use: 'Text' },
  { key: 'muted', light: '#5b7083', dark: '#a2a9b8', use: 'Secondary text, inactive tabs and icons' },
  { key: 'line', light: '#ebeef0', dark: '#2e2e38', use: 'Card borders, dividers, the line under tabs' },
  { key: 'line-strong', light: '#d9dee3', dark: '#3a3a46', use: 'Input and filter-pill borders' },
  { key: 'brand', light: '#7c3aed', dark: '#7c3aed', use: 'Fills: Post, primary buttons, prompt bubble, badge, Live ring', on: [{ fg: 'brand-foreground' }] },
  { key: 'brand-foreground', light: '#ffffff', dark: '#ffffff', use: 'Text on brand' },
  { key: 'brand-text', light: '#7c3aed', dark: '#a78bfa', use: 'Violet as text or icon: active tab and nav, liked heart, links' },
  { key: 'brand-soft', light: '#f5f3ff', dark: '#2a2340', use: 'Active desktop nav row, unread alert rows', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'unread', light: '#f5f3ff', dark: '#2a2340', use: 'Unread alert rows (= brand-soft)', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'success', light: '#1e7b4a', dark: '#4cc38a', use: 'Live site found' },
  { key: 'danger', light: '#b3261e', dark: '#ff8a80', use: 'Destructive text and errors' },
  { key: 'focus', light: '#7c3aed', dark: '#a78bfa', use: '2 px focus ring' },
  { key: 'tint-butter', light: '#fbedc4', dark: '#fbedc4', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-sky', light: '#dcebfb', dark: '#dcebfb', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-mint', light: '#d9f2e3', dark: '#d9f2e3', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-blush', light: '#fadfd8', dark: '#fadfd8', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'on-tint', light: '#212121', dark: '#212121', use: 'Text on any tint' },
]

function colorOf(key: TokenKey, theme: 'light' | 'dark'): string {
  return TOKENS.find((t) => t.key === key)![theme]
}

/** "ink on --bg 17.9:1 AAA", for one theme. */
export function contrastLabel(row: TokenRow, check: Check, theme: 'light' | 'dark'): string {
  const ratio = contrastRatio(colorOf(check.fg, theme), row[theme])
  const min = check.min ?? 4.5
  const grade = ratio < min ? 'fails' : min === 3 ? 'passes 3:1' : ratio >= 7 ? 'AAA' : 'AA'
  return `${check.fg} on --${row.key} ${ratio.toFixed(2)}:1 ${grade}`
}

export function TokenSwatches() {
  return (
    <div className="overflow-x-auto rounded-bubble border border-line">
      <table className="w-full min-w-[640px] border-collapse text-start text-small">
        <caption className="sr-only">Color tokens, light and dark, with contrast of the text that sits on them</caption>
        <thead>
          <tr className="border-b border-line text-meta text-muted">
            <th scope="col" className="p-2.5 text-start font-semibold">Token</th>
            <th scope="col" className="p-2.5 text-start font-semibold">Light</th>
            <th scope="col" className="p-2.5 text-start font-semibold">Dark</th>
            <th scope="col" className="p-2.5 text-start font-semibold">Use</th>
          </tr>
        </thead>
        <tbody>
          {TOKENS.map((row) => (
            <tr key={row.key} className="border-b border-line align-top last:border-b-0">
              <th scope="row" dir="ltr" className="p-2.5 text-start font-mono text-code font-medium">
                --{row.key}
              </th>
              {(['light', 'dark'] as const).map((theme) => (
                <td key={theme} className="p-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-8 shrink-0 rounded-input border border-line-strong"
                      style={{ backgroundColor: row[theme] }}
                    />
                    <span dir="ltr" className="font-mono text-meta">
                      {row[theme]}
                    </span>
                  </div>
                  {row.on?.map((check) => (
                    <p key={check.fg} dir="ltr" className="mt-1 text-meta text-muted">
                      {contrastLabel(row, check, theme)}
                    </p>
                  ))}
                </td>
              ))}
              <td className="p-2.5 text-muted">{row.use}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Fonts and type scale

const TYPE_SCALE: [string, string, string][] = [
  ['Wordmark 23 / 800', 'text-wordmark', 'PromptPit'],
  ['Page title 26 / 800', 'text-page-title', 'Alerts'],
  ['Profile name 23 / 700', 'text-profile-name', 'Maya Rosen'],
  ['Screen title 17 / 600', 'text-screen-title', 'New post'],
  ['Name 15.5 / 600', 'text-name font-semibold', 'Maya Rosen'],
  ['Body 15 phone, 16 desktop', 'text-base', 'First thing I built that I use every day.'],
  ['Button 14.5 / 600', 'text-button font-semibold', 'Open live app'],
  ['Small 13.5', 'text-small', 'A 12-week habit heatmap for your phone'],
  ['Meta 12.5', 'text-meta', 'Shared a prompt, 2 h ago'],
  ['Tab label 11.5', 'text-tab-label', 'Feed'],
  ['Code 13 / 1.6, DM Mono', 'font-mono text-code', 'npm run check'],
]

export function FontSpecimens() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-bubble bg-surface p-3.5">
          <p className="text-meta text-muted">Rubik, 300 to 900: all UI text in English and Hebrew</p>
          <p className="text-screen-title font-normal">Share what you built (400)</p>
          <p className="text-screen-title font-semibold">Share what you built (600)</p>
          <p className="text-screen-title font-extrabold">Share what you built (800)</p>
          <p dir="rtl" lang="he" className="text-screen-title font-normal">
            לשתף את מה שבנית (400)
          </p>
          <p dir="rtl" lang="he" className="text-screen-title font-semibold">
            לשתף את מה שבנית (600)
          </p>
          <p dir="rtl" lang="he" className="text-screen-title font-extrabold">
            לשתף את מה שבנית (800)
          </p>
        </div>
        <div dir="ltr" className="flex flex-col gap-1 rounded-bubble bg-surface p-3.5">
          <p className="text-meta text-muted">DM Mono 400 and 500: prompts, code, repo names, paths</p>
          <p className="font-mono text-code font-normal">const prompt = &apos;Build a habit tracker&apos; (400)</p>
          <p className="font-mono text-code font-medium">maya-rosen/habit-heatmap (500)</p>
          <p className="font-mono text-code">src/features/post-card/PromptBubble.tsx</p>
          <p lang="he" className="font-mono text-code">
            עברית בגופן מונוספייס נופלת ל-Rubik
          </p>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-bubble border border-line">
        {TYPE_SCALE.map(([label, className, sample]) => (
          <li key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 p-2.5">
            <span className="text-meta text-muted">{label}</span>
            <span className={className}>{sample}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Avatars

/** A handle that `tintFor` maps to the given tint, so the grid shows every tint. */
function handleForTint(tint: Tint): string {
  for (let i = 0; ; i++) {
    const handle = `demo-${i}`
    if (tintFor(handle) === tint) return handle
  }
}

const AVATAR_SIZES = [20, 38, 44, 76] as const

export function AvatarGrid() {
  return (
    <div className="flex flex-col gap-3">
      {AVATAR_SIZES.map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-3">
          <span className="w-14 text-meta text-muted">{size} px</span>
          {TINTS.map((tint) => (
            <Avatar key={tint} name="Maya Rosen" handle={handleForTint(tint)} size={size} />
          ))}
          <Avatar name="Dana Levi" size={size} variant="brand" />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-14 text-meta text-muted">Hebrew</span>
        <Avatar name="יעל כהן" handle="yael-cohen" size={44} />
        <span className="w-14 text-meta text-muted">Photo</span>
        <Avatar name="Photo avatar" size={76} src="/favicon.svg" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Frames: light and dark, LTR and RTL, phone and desktop width

interface Sample {
  author: string
  kind: string
  caption: string
  model: string
  output: string
  repoDescription: string
  updated: string
  viewCode: string
  openLive: string
  like: string
  comment: string
  likersShort: string
  likersLong: string
  liveHeading: string
  viewAll: string
  projectLabel: string
  composerPlaceholder: string
  composerType: string
  composerPost: string
  tabEveryone: string
  tabFriends: string
  filterAll: string
  tiles: { repo: string; author: string; tint: Tint }[]
}

const SAMPLE_PROMPT = `Build a habit tracker as a single-page React + Vite app.
Store everything in localStorage.
Show a 12-week heatmap like GitHub's contribution graph,
one row per habit.
Make it installable as a PWA.
Keep every component under 150 lines.
Add tests for the streak logic.
Use TypeScript in strict mode.
Describe the file layout before you write any code.
Then write the code.`

const SAMPLES: Record<'en' | 'he', Sample> = {
  en: {
    author: 'Maya Rosen',
    kind: 'Shared a prompt, 2 h ago',
    caption: "First thing I've built that I use every day. The heatmap took one prompt.",
    model: 'Claude Opus 5.5',
    output: 'Created 9 files. HabitGrid renders 84 day cells per habit.',
    repoDescription: 'A 12-week habit heatmap for your phone',
    updated: 'Updated yesterday',
    viewCode: 'View code',
    openLive: 'Open live app',
    like: 'Like, 24 likes',
    comment: 'Comment, 6 comments',
    likersShort: 'Omar, Tal +22',
    likersLong: 'Omar Haddad, Tal Mizrahi and 22 others like this',
    liveHeading: 'Live this week',
    viewAll: 'View all',
    projectLabel: 'Project',
    composerPlaceholder: 'Share a prompt, a project or a thought',
    composerType: 'Prompt',
    composerPost: 'Post',
    tabEveryone: 'Everyone',
    tabFriends: 'Friends',
    filterAll: 'All posts',
    tiles: [
      { repo: 'habit-heatmap', author: 'Maya Rosen', tint: 'butter' },
      { repo: 'shiur-bot', author: 'Tal Mizrahi', tint: 'sky' },
      { repo: 'recipe-scaler', author: 'Omar Haddad', tint: 'mint' },
      { repo: 'focus-timer', author: 'Dana Levi', tint: 'blush' },
      { repo: 'a-very-long-repository-name-that-is-ellipsised', author: 'Yael Cohen', tint: 'butter' },
    ],
  },
  he: {
    author: 'יעל כהן',
    kind: 'פרומפט חדש, לפני שעתיים',
    caption: 'הדבר הראשון שבניתי ואני משתמשת בו כל יום. המפה לקחה פרומפט אחד.',
    model: 'Claude Opus 5.5',
    output: 'נוצרו 9 קבצים. HabitGrid מציג 84 תאי יום לכל הרגל.',
    repoDescription: 'מפת חום של הרגלים ל-12 שבועות',
    updated: 'עודכן אתמול',
    viewCode: 'צפייה בקוד',
    openLive: 'פתיחת האפליקציה',
    like: 'לייק, 24 לייקים',
    comment: 'תגובה, 6 תגובות',
    likersShort: 'עומר, טל ועוד 22',
    likersLong: 'עומר חדאד, טל מזרחי ועוד 22 אהבו את זה',
    liveHeading: 'פעיל השבוע',
    viewAll: 'הצגת הכול',
    projectLabel: 'פרויקט',
    composerPlaceholder: 'לשתף פרומפט, פרויקט או מחשבה',
    composerType: 'פרומפט',
    composerPost: 'פרסום',
    tabEveryone: 'כולם',
    tabFriends: 'חברים',
    filterAll: 'כל הפוסטים',
    tiles: [
      { repo: 'habit-heatmap', author: 'יעל כהן', tint: 'butter' },
      { repo: 'shiur-bot', author: 'טל מזרחי', tint: 'sky' },
      { repo: 'recipe-scaler', author: 'עומר חדאד', tint: 'mint' },
      { repo: 'focus-timer', author: 'דנה לוי', tint: 'blush' },
      { repo: 'a-very-long-repository-name-that-is-ellipsised', author: 'מאיה רוזן', tint: 'butter' },
    ],
  },
}

interface FrameProps {
  theme: 'light' | 'dark'
  dir: 'ltr' | 'rtl'
  width: 'phone' | 'desktop'
  children: (sample: Sample) => ReactNode
}

/** One bordered frame: forced theme and direction, a container for the `@post:` desktop layouts, and its own language. */
function Frame({ theme, dir, width, children }: FrameProps) {
  const lng = dir === 'rtl' ? 'he' : 'en'
  const frameI18n = useMemo(() => i18n.cloneInstance({ lng }), [lng])
  const caption = `${theme === 'dark' ? 'Dark' : 'Light'}, ${dir.toUpperCase()}, ${width === 'phone' ? 'phone 390 px' : 'desktop column 640 px'}`
  return (
    <figure className="m-0 flex max-w-full flex-col gap-2">
      <figcaption className="text-meta text-muted">{caption}</figcaption>
      <div
        dir={dir}
        lang={lng}
        data-frame={`${theme}-${dir}-${width}`}
        className={cn(
          '@container flex max-w-full flex-col gap-3 rounded-card border border-line bg-page p-3 text-ink',
          // `light` re-scopes the tokens, so a light frame stays light on a page whose <html> is dark.
          theme === 'dark' ? 'dark' : 'light',
          width === 'phone' ? 'w-[390px]' : 'w-[640px]',
        )}
      >
        <I18nextProvider i18n={frameI18n}>{children(SAMPLES[lng])}</I18nextProvider>
      </div>
    </figure>
  )
}

/** The four theme x direction frames, at the given width. */
function FrameSet({ width, children }: { width: FrameProps['width']; children: FrameProps['children'] }) {
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-8">
      {(['light', 'dark'] as const).flatMap((theme) =>
        (['ltr', 'rtl'] as const).map((dir) => (
          <Frame key={`${theme}-${dir}`} theme={theme} dir={dir} width={width}>
            {children}
          </Frame>
        )),
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// The pieces

/** The Live row (SPEC §6.3): a heading with "View all" at its end, then story circles that scroll sideways. */
function LiveRowReference({ sample }: { sample: Sample }) {
  return (
    <section aria-label={sample.liveHeading} className="flex flex-col">
      <div className="flex h-9 items-center justify-between px-1">
        <h3 className="text-[16px] font-medium">{sample.liveHeading}</h3>
        <a href="#view-all" className="flex min-h-11 items-center text-small text-ink">
          {sample.viewAll}
        </a>
      </div>
      <div className="-mx-3 flex gap-[18px] overflow-x-auto px-4 pt-2 pb-3.5">
        {sample.tiles.map((tile) => (
          <LiveTile key={tile.repo} repo={tile.repo} authorName={tile.author} tint={tile.tint} onOpen={() => {}} />
        ))}
      </div>
    </section>
  )
}

/** The composer card (SPEC §6.3, §7.4): the user's avatar and the placeholder, a divider, then the type menu and the primary Post button. Static here; M3.5 makes it live. */
function ComposerCardReference({ sample }: { sample: Sample }) {
  return (
    <Card data-slot="composer-card" aria-label={sample.composerPlaceholder} role="group" className="px-3.5 py-3">
      <div className="flex items-center gap-2.5 border-b border-line pb-3">
        <Avatar name="Dana Levi" handle="dana-levi" size={38} variant="brand" decorative />
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center text-start text-muted">
          <span dir="auto" className="truncate">
            {sample.composerPlaceholder}
          </span>
        </button>
      </div>
      <div className="flex items-center justify-between pt-2.5">
        <button type="button" className="flex min-h-11 items-center gap-1 text-small text-muted">
          {sample.composerType}
          <ChevronDownIcon aria-hidden className="size-4" />
        </button>
        <Button size="sm">{sample.composerPost}</Button>
      </div>
    </Card>
  )
}

/** Underlined tabs with the one filter pill at the end of the row (SPEC §7.4). */
function TabsRowReference({ sample }: { sample: Sample }) {
  return (
    <Tabs defaultValue="everyone" className="gap-0">
      <div className="flex items-end border-b border-line px-1">
        <TabsList className="w-auto flex-1 border-b-0">
          <TabsTrigger value="everyone">{sample.tabEveryone}</TabsTrigger>
          <TabsTrigger value="friends">{sample.tabFriends}</TabsTrigger>
        </TabsList>
        <FilterPill className="mb-1.5 ms-auto">{sample.filterAll}</FilterPill>
      </div>
    </Tabs>
  )
}

/** The repo card (SPEC §6.5.3, §7.4): a square initials cover on the repo's tint; buttons stack on phones and sit in the row on desktop. */
function RepoCardReference({ sample }: { sample: Sample }) {
  return (
    <div
      role="group"
      aria-label={sample.projectLabel}
      data-slot="repo-card"
      className="mt-2.5 flex flex-col gap-2.5 rounded-card border border-line bg-surface p-3 @post:flex-row @post:flex-wrap @post:items-center @post:gap-3 @post:p-3.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 @post:basis-[220px]">
        <span
          aria-hidden
          className={cn(
            'flex size-14 shrink-0 items-center justify-center rounded-cover text-[19px] font-extrabold tracking-[-0.02em] text-on-tint @post:size-16 @post:text-[21px]',
            TINT_BG.butter,
          )}
        >
          HH
        </span>
        <div className="flex min-w-0 flex-col leading-snug">
          <span dir="ltr" className="truncate font-mono text-code font-medium">
            maya-rosen/habit-heatmap
          </span>
          <span dir="auto" className="text-small text-muted">
            {sample.repoDescription}
          </span>
          <div className="flex flex-wrap items-center gap-x-3 text-meta text-muted">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-pill" style={{ backgroundColor: '#2f6fd6' }} />
              TypeScript
            </span>
            <span className="flex items-center gap-0.5">
              <StarIcon aria-hidden className="size-3 fill-current" />
              14
            </span>
            <span>{sample.updated}</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 @post:flex">
        <Button variant="secondary" className="@post:px-[18px]">
          {sample.viewCode}
        </Button>
        <Button className="@post:px-[18px]">{sample.openLive}</Button>
      </div>
    </div>
  )
}

/** The actions row (SPEC §6.4.3): Like and Comment with counts, three small avatars and the likers line; 90 px stays clear at the inline-end on phones. */
function ActionsRowReference({ sample }: { sample: Sample }) {
  return (
    <div className="-mx-2.5 mt-3 flex h-11 items-center gap-0.5 border-t border-line pe-[90px] @post:pe-0">
      <button type="button" aria-pressed="true" aria-label={sample.like} className="flex h-11 items-center gap-[7px] px-2.5 text-button font-semibold text-brand-text">
        <HeartIcon aria-hidden className="size-[21px] fill-current" />
        <span className="text-ink">24</span>
      </button>
      <button type="button" aria-label={sample.comment} className="flex h-11 items-center gap-[7px] px-2.5 text-button font-semibold text-muted">
        <MessageCircleIcon aria-hidden className="size-[21px]" />
        <span className="text-ink">6</span>
      </button>
      <button type="button" aria-label={sample.likersLong} className="flex h-11 min-w-0 items-center gap-2 px-2 text-meta text-muted @post:text-small">
        <span aria-hidden className="flex shrink-0">
          {(['mint', 'sky', 'blush'] as const).map((tint, i) => (
            <Avatar
              key={tint}
              name="Omar Haddad"
              handle={handleForTint(tint)}
              size={20}
              decorative
              className={cn('size-[22px] border-2 border-bg', i > 0 && '-ms-[7px]')}
            />
          ))}
        </span>
        <span aria-hidden className="truncate @post:hidden">
          {sample.likersShort}
        </span>
        <span aria-hidden className="hidden truncate @post:inline">
          {sample.likersLong}
        </span>
      </button>
    </div>
  )
}

/** A whole prompt post as a card (`@container`, so `@post:` layouts work): header, caption, prompt bubble, output bubble, repo card, actions row. */
function PostReference({ sample }: { sample: Sample }) {
  return (
    <Card as="article" className="@container flex flex-col">
      <header className="flex items-center gap-2.5">
        <Avatar name={sample.author} handle="maya-rosen" size={44} decorative />
        <div className="flex min-w-0 flex-col leading-tight">
          <span dir="auto" className="text-name font-semibold">
            {sample.author}
          </span>
          <span className="text-meta text-muted">{sample.kind}</span>
        </div>
      </header>
      <p dir="auto" className="mt-1.5">
        {sample.caption}
      </p>
      <PromptBubble className="mt-2" prompt={SAMPLE_PROMPT} />
      <OutputBubble model={sample.model}>{sample.output}</OutputBubble>
      <RepoCardReference sample={sample} />
      <ActionsRowReference sample={sample} />
    </Card>
  )
}

/** Prompt bubble, output bubble, repo card and actions row: phone and desktop width, light and dark, LTR and RTL. */
export function PostPiecesReference() {
  return (
    <div className="flex flex-col gap-8">
      <FrameSet width="phone">{(sample) => <PostReference sample={sample} />}</FrameSet>
      <FrameSet width="desktop">{(sample) => <PostReference sample={sample} />}</FrameSet>
    </div>
  )
}

/** The Live story circles row (64 px circles, horizontal scroll) in the four theme and direction combinations. */
export function LiveRowReferenceSet() {
  return <FrameSet width="phone">{(sample) => <LiveRowReference sample={sample} />}</FrameSet>
}

/** The feed top under the Live row: the composer card, then underlined tabs with the filter pill. */
export function FeedTopReference() {
  return (
    <FrameSet width="phone">
      {(sample) => (
        <>
          <ComposerCardReference sample={sample} />
          <TabsRowReference sample={sample} />
        </>
      )}
    </FrameSet>
  )
}
