// Dev-gallery reference pieces for the clean pass (SPEC §6.4.3, §7, docs/design/CLEAN-PASS.md): token swatches with
// contrast labels, both fonts, the avatar grid, and the real post forms (prompt card, compact rows, prompt and output
// blocks, repo card, likers line, large tiles) in light and dark, LTR and RTL. Literal English demo labels are allowed
// here (SPEC §9 exception for src/app/dev); the shared components use i18n, and each RTL frame renders them in Hebrew.
import { useMemo, type ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import type { Post, RepoRef } from '@shared/domain/types.ts'
import { TINTS, tintFor, type Tint } from '@shared/rules/avatar.ts'
import { Avatar } from '@/components/Avatar'
import { FilterPill } from '@/components/FilterPill'
import { Card } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RepoCard } from '@/features/github/RepoCard'
import { LargeTile } from '@/features/live/LargeTile'
import { LikersLine } from '@/features/post-card/LikersLine'
import { OutputBlock } from '@/features/post-card/OutputBlock'
import { PostCardView } from '@/features/post-card/PostCardView'
import { PostRow } from '@/features/post-card/PostRow'
import { PromptBlock } from '@/features/post-card/PromptBlock'
import { PromptCard } from '@/features/post-card/PromptCard'
import type { PromptPost } from '@/features/post-card/types'
import { i18n } from '@/i18n'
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
  | 'brand-line'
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
  { key: 'surface', light: '#f7f8fa', dark: '#24242c', use: 'Output block, repo card, inactive chips', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'ink', light: '#212121', dark: '#ededf0', use: 'Text' },
  { key: 'muted', light: '#5b7083', dark: '#a2a9b8', use: 'Secondary text, inactive tabs and icons' },
  { key: 'line', light: '#ebeef0', dark: '#2e2e38', use: 'Card borders, dividers, the line under tabs' },
  { key: 'line-strong', light: '#d9dee3', dark: '#3a3a46', use: 'Input, secondary button and filter-pill borders' },
  { key: 'brand', light: '#7c3aed', dark: '#7c3aed', use: 'Fills: the one primary action and the unread badge', on: [{ fg: 'brand-foreground' }] },
  { key: 'brand-foreground', light: '#ffffff', dark: '#ffffff', use: 'Text on brand' },
  { key: 'brand-text', light: '#7c3aed', dark: '#a78bfa', use: 'Violet as text or icon: active tab and nav, liked heart, links' },
  { key: 'brand-soft', light: '#f5f3ff', dark: '#2a2340', use: 'Prompt block, active nav link, unread alert rows', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'brand-line', light: '#ddd6fe', dark: '#453a70', use: 'Border of the prompt block' },
  { key: 'unread', light: '#f5f3ff', dark: '#2a2340', use: 'Unread alert rows (= brand-soft)', on: [{ fg: 'ink' }, { fg: 'muted' }, { fg: 'brand-text' }] },
  { key: 'success', light: '#1e7b4a', dark: '#4cc38a', use: 'Live site found' },
  { key: 'danger', light: '#b3261e', dark: '#ff8a80', use: 'Destructive text and errors' },
  { key: 'focus', light: '#7c3aed', dark: '#a78bfa', use: '2 px focus ring' },
  { key: 'tint-butter', light: '#fbedc4', dark: '#4a3f1c', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-sky', light: '#dcebfb', dark: '#1e3550', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-mint', light: '#d9f2e3', dark: '#1d3f30', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'tint-blush', light: '#fadfd8', dark: '#4d2b24', use: 'Avatar and repo tint', on: [{ fg: 'on-tint' }] },
  { key: 'on-tint', light: '#212121', dark: '#ededf0', use: 'Text on any tint' },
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
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full min-w-[640px] border-collapse text-start text-meta">
        <caption className="sr-only">Color tokens, light and dark, with contrast of the text that sits on them</caption>
        <thead>
          <tr className="border-b border-line text-small text-muted">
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
                      className="size-8 shrink-0 rounded-panel border border-line-strong"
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
  ['Title 24 / 800', 'text-title', 'PromptPit'],
  ['Heading 18 / 600', 'text-heading', 'Live this week'],
  ['Body 16 / 400, 1.5', 'text-body', 'First thing I built that I use every day.'],
  ['Name 16 / 600', 'text-name', 'Maya Rosen'],
  ['Label 14 / 600', 'text-label', 'Open live app'],
  ['Meta 14 / 400', 'text-meta', 'Shared a prompt, 2 h ago'],
  ['Small 12 / 500', 'text-small', 'Prompt'],
  ['Code 13 / 1.6, DM Mono', 'font-mono text-code', 'npm run check'],
]

export function FontSpecimens() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-panel bg-surface p-3.5">
          <p className="text-meta text-muted">Rubik, 300 to 900: all UI text in English and Hebrew</p>
          <p className="text-heading font-normal">Share what you built (400)</p>
          <p className="text-heading font-semibold">Share what you built (600)</p>
          <p className="text-heading font-extrabold">Share what you built (800)</p>
          <p dir="rtl" lang="he" className="text-heading font-normal">
            לשתף את מה שבנית (400)
          </p>
          <p dir="rtl" lang="he" className="text-heading font-semibold">
            לשתף את מה שבנית (600)
          </p>
          <p dir="rtl" lang="he" className="text-heading font-extrabold">
            לשתף את מה שבנית (800)
          </p>
        </div>
        <div dir="ltr" className="flex flex-col gap-1 rounded-panel bg-surface p-3.5">
          <p className="text-meta text-muted">DM Mono 400 and 500: prompts, code, repo names, paths</p>
          <p className="font-mono text-code font-normal">const prompt = &apos;Build a habit tracker&apos; (400)</p>
          <p className="font-mono text-code font-medium">maya-rosen/habit-heatmap (500)</p>
          <p className="font-mono text-code">src/features/post-card/PromptBlock.tsx</p>
          <p lang="he" className="font-mono text-code">
            עברית בגופן מונוספייס נופלת ל-Rubik
          </p>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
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

const AVATAR_SIZES = [28, 36, 38, 44, 76] as const

export function AvatarGrid() {
  return (
    <div className="flex flex-col gap-3">
      {AVATAR_SIZES.map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-3">
          <span className="w-14 text-meta text-muted">{size} px</span>
          {TINTS.map((tint) => (
            <Avatar key={tint} name="Maya Rosen" handle={handleForTint(tint)} size={size} />
          ))}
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
  liker: string
  caption: string
  noteCaption: string
  output: string
  repoDescription: string
  liveHeading: string
  viewAll: string
  tabEveryone: string
  tabFriends: string
  filterAll: string
}

const SAMPLE_PROMPT = `Build a habit tracker as a single-page React + Vite app.
Store everything in localStorage.

Show a 12-week heatmap like GitHub's contribution graph,
one row per habit.
Make it installable as a PWA.

Keep every component under 150 lines.
Add tests for the streak logic.`

const SAMPLES: Record<'en' | 'he', Sample> = {
  en: {
    author: 'Maya Rosen',
    liker: 'Sofia Alvarez',
    caption: "First thing I've built that I use every day. The heatmap took one prompt.",
    noteCaption: 'Office hours moved to Thursday this week.',
    output: 'Created 9 files. HabitGrid renders 84 day cells per habit.',
    repoDescription: 'A 12-week habit heatmap for your phone',
    liveHeading: 'Live this week',
    viewAll: 'View all',
    tabEveryone: 'Everyone',
    tabFriends: 'Friends',
    filterAll: 'All posts',
  },
  he: {
    author: 'יעל כהן',
    liker: 'עומר חדאד',
    caption: 'הדבר הראשון שבניתי ואני משתמשת בו כל יום. המפה לקחה פרומפט אחד.',
    noteCaption: '"No date" במקום לנחש, זה השינוי הכי חכם פה',
    output: 'נוצרו 9 קבצים. HabitGrid מציג 84 תאי יום לכל הרגל.',
    repoDescription: 'מפת חום של הרגלים ל-12 שבועות',
    liveHeading: 'עלו לאוויר השבוע',
    viewAll: 'להצגת הכול',
    tabEveryone: 'כולם',
    tabFriends: 'חברים',
    filterAll: 'כל הפוסטים',
  },
}

// A fixed clock, so the sample times never change.
const NOW = new Date('2026-12-08T12:00:00Z')

const BASE = { authorId: 'demo', createdAt: '2026-12-08T10:00:00Z', likeCount: 24, commentCount: 6 }

const demoRepo = (sample: Sample, name = 'habit-heatmap', live = true): RepoRef => ({
  owner: 'maya-rosen',
  name,
  url: `https://github.com/maya-rosen/${name}`,
  liveUrl: live ? `https://maya-rosen.github.io/${name}/` : undefined,
  snapshot: {
    description: sample.repoDescription,
    language: 'TypeScript',
    stars: 14,
    pushedAt: '2026-12-07T10:00:00Z',
    defaultBranch: 'main',
    fetchedAt: '2026-12-08T10:00:00Z',
  },
})

const demoPrompt = (sample: Sample): PromptPost => ({
  ...BASE,
  id: 'prompt',
  type: 'prompt',
  prompt: SAMPLE_PROMPT,
  model: 'Claude Opus 5.5',
  caption: sample.caption,
})

interface FrameProps {
  theme: 'light' | 'dark'
  dir: 'ltr' | 'rtl'
  width: 'phone' | 'desktop'
  children: (sample: Sample, width: 'phone' | 'desktop') => ReactNode
}

/** One bordered frame: forced theme and direction, and its own language. */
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
          'flex max-w-full flex-col gap-3 rounded-card border border-line bg-page p-3 text-ink',
          // `light` re-scopes the tokens, so a light frame stays light on a page whose <html> is dark.
          theme === 'dark' ? 'dark' : 'light',
          width === 'phone' ? 'w-[390px]' : 'w-[640px]',
        )}
      >
        <I18nextProvider i18n={frameI18n}>{children(SAMPLES[lng], width)}</I18nextProvider>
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

/** A prompt card, compact rows, then the pieces of the post page (SPEC §6.4.3). */
function PostForms({ sample, width }: { sample: Sample; width: 'phone' | 'desktop' }) {
  const author = { displayName: sample.author, handle: 'maya-rosen' }
  const prompt = demoPrompt(sample)
  const rows: Post[] = [
    prompt,
    { ...BASE, id: 'project', type: 'link', url: demoRepo(sample).url, repo: demoRepo(sample), commentCount: 0 },
    { ...BASE, id: 'note', type: 'text', caption: sample.noteCaption, likeCount: 0, commentCount: 0 },
  ]
  return (
    <>
      <PromptCard post={prompt} author={author} href="/p/demo" liked onToggleLike={() => {}} clamp={width === 'phone' ? 3 : 5} now={NOW} />
      <Card className="divide-y divide-line overflow-hidden p-0">
        {rows.map((post) => (
          <PostRow key={post.id} post={post} author={author} href="/p/demo" liked={post.type === 'prompt'} now={NOW} />
        ))}
      </Card>
      <Card className="flex flex-col gap-3">
        <PromptBlock prompt={SAMPLE_PROMPT} model="Claude Opus 5.5" />
        <OutputBlock output={sample.output} />
        <RepoCard repo={demoRepo(sample)} onViewCode={() => {}} onOpenLive={() => {}} now={NOW} />
        <LikersLine name={sample.liker} count={3} onOpen={() => {}} />
      </Card>
      <RepoCard repo={demoRepo(sample)} status="loading" onViewCode={() => {}} onOpenLive={() => {}} />
      <RepoCard repo={demoRepo(sample)} status="error" onViewCode={() => {}} onOpenLive={() => {}} />
    </>
  )
}

/** Prompt card, compact rows, blocks, repo card and likers line: phone and desktop width, light and dark, LTR and RTL. */
export function PostPiecesReference() {
  return (
    <div className="flex flex-col gap-8">
      {(['phone', 'desktop'] as const).map((width) => (
        <FrameSet key={width} width={width}>
          {(sample, w) => <PostForms sample={sample} width={w} />}
        </FrameSet>
      ))}
    </div>
  )
}

/** The one post card in each state (NETWORK §4): by type, liked, with and without counts, clamped. */
function PostCards({ sample }: { sample: Sample }) {
  const author = { displayName: sample.author, handle: 'maya-rosen' }
  const common = { author, now: NOW, onToggleLike: () => {}, onOpenLikers: () => {} }
  return (
    <>
      <PostCardView
        {...common}
        liked
        likerName={sample.liker}
        post={{ ...demoPrompt(sample), id: 'card-prompt', output: sample.output, repo: demoRepo(sample) }}
      />
      <PostCardView
        {...common}
        liked={false}
        likerName={sample.liker}
        post={{ ...BASE, id: 'card-project', type: 'link', url: demoRepo(sample).url, repo: demoRepo(sample), likeCount: 2, commentCount: 0 }}
      />
      <PostCardView
        {...common}
        liked={false}
        post={{ ...demoPrompt(sample), id: 'card-code', repo: demoRepo(sample, 'shiur-bot', false), likeCount: 0, commentCount: 1 }}
      />
      <PostCardView
        {...common}
        liked={false}
        post={{ ...BASE, id: 'card-text', type: 'text', caption: sample.noteCaption, likeCount: 0, commentCount: 0 }}
      />
    </>
  )
}

/**
 * The phone's full-bleed state: no radius, no side borders, no shadow, edge to edge. The card's own `max-sm:` classes
 * follow the window, not the frame, so the frame applies them itself (`-mx-3` cancels the frame's padding).
 */
function PhonePostCards({ sample }: { sample: Sample }) {
  const common = { author: { displayName: sample.author, handle: 'maya-rosen' }, now: NOW, onToggleLike: () => {} }
  const bleed = '-mx-3 rounded-none border-x-0 shadow-none'
  return (
    <>
      <PostCardView
        {...common}
        liked
        likerName={sample.liker}
        onOpenLikers={() => {}}
        className={bleed}
        post={{ ...demoPrompt(sample), id: 'phone-prompt' }}
      />
      <PostCardView
        {...common}
        liked={false}
        className={bleed}
        post={{ ...BASE, id: 'phone-text', type: 'text', caption: sample.noteCaption, likeCount: 0, commentCount: 0 }}
      />
    </>
  )
}

/** The post card in light and dark, LTR and RTL: the column form, then the phone's full-bleed form. */
export function PostCardReference() {
  return (
    <div className="flex flex-col gap-8">
      <FrameSet width="desktop">{(sample) => <PostCards sample={sample} />}</FrameSet>
      <FrameSet width="phone">{(sample) => <PhonePostCards sample={sample} />}</FrameSet>
    </div>
  )
}

/** A shelf of large tiles that scrolls sideways (tiles 264 px). */
export function LargeTilesReference() {
  return (
    <FrameSet width="phone">
      {(sample) => (
        <section aria-label={sample.liveHeading} className="flex flex-col">
          <div className="flex h-11 items-center justify-between px-1">
            <h3 className="text-heading">{sample.liveHeading}</h3>
            <a href="#view-all" className="flex min-h-11 items-center text-label text-brand-text">
              {sample.viewAll}
            </a>
          </div>
          {/* `relative`: anything sr-only inside must be clipped by the row, or it widens the page. */}
          <div className="relative -mx-3 flex gap-3 overflow-x-auto px-3 pb-1">
            {['habit-heatmap', 'shiur-bot', 'a-very-long-repository-name-that-is-ellipsised'].map((name, i) => (
              <LargeTile
                key={name}
                className="w-[264px] shrink-0"
                repo={demoRepo(sample, name, i !== 1)}
                authorName={sample.author}
                onOpenLive={() => {}}
                onViewCode={() => {}}
              />
            ))}
          </div>
        </section>
      )}
    </FrameSet>
  )
}

/** The feed's first row on a phone: underlined tabs with the filter pill. */
export function FeedTopReference() {
  return (
    <FrameSet width="phone">
      {(sample) => (
        <Tabs defaultValue="everyone" className="gap-0">
          <div className="flex items-end border-b border-line px-1">
            <TabsList className="w-auto flex-1 border-b-0">
              <TabsTrigger value="everyone">{sample.tabEveryone}</TabsTrigger>
              <TabsTrigger value="friends">{sample.tabFriends}</TabsTrigger>
            </TabsList>
            <FilterPill className="mb-1.5 ms-auto">{sample.filterAll}</FilterPill>
          </div>
        </Tabs>
      )}
    </FrameSet>
  )
}
