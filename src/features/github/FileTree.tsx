// The code viewer's file tree (SPEC §6.5.4): folders first, each collapsible. A tree GitHub cut short (`truncated`) shows
// its top level and reads each folder when it is opened. Names are paths: always LTR, never mirrored; the indent and the
// chevron follow the reading direction.
import { useMemo } from 'react'
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RepoTree } from '@shared/api.ts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRepoTree } from '@/data/github-hooks'
import { cn } from '@/lib/utils'
import { useProxyStatus } from './viewer-status'

type Entry = RepoTree['entries'][number]

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/** Folders first, then files, each by name (case-insensitive, as GitHub lists them). */
function byKindThenName(a: Entry, b: Entry): number {
  if (a.type !== b.type) return a.type === 'tree' ? -1 : 1
  return nameOf(a.path).localeCompare(nameOf(b.path), 'en', { sensitivity: 'base' }) || nameOf(a.path).localeCompare(nameOf(b.path), 'en')
}

/** The entries under each folder (`''` is the root), sorted. */
function indexTree(entries: readonly Entry[]): Map<string, Entry[]> {
  const index = new Map<string, Entry[]>()
  for (const entry of entries) {
    const parent = parentOf(entry.path)
    const list = index.get(parent)
    if (list) list.push(entry)
    else index.set(parent, [entry])
  }
  for (const list of index.values()) list.sort(byKindThenName)
  return index
}

interface Source {
  owner: string
  repo: string
  gitRef: string
  /** The whole tree by folder; `null` when it was truncated and each folder is read when opened. */
  index: Map<string, Entry[]> | null
  expanded: ReadonlySet<string>
  selected: string | null
  onToggle(path: string): void
  onSelect(path: string): void
}

interface FileTreeProps {
  owner: string
  repo: string
  tree: RepoTree
  expanded: ReadonlySet<string>
  selected: string | null
  onToggle(path: string): void
  onSelect(path: string): void
  className?: string
}

export function FileTree({ owner, repo, tree, expanded, selected, onToggle, onSelect, className }: FileTreeProps) {
  const { t } = useTranslation()
  const full = useMemo(() => indexTree(tree.entries), [tree.entries])
  const source: Source = { owner, repo, gitRef: tree.ref, index: tree.truncated ? null : full, expanded, selected, onToggle, onSelect }
  return (
    <nav aria-label={t('code.files')} className={cn('min-w-0 py-2', className)}>
      <Entries entries={full.get('') ?? []} depth={0} source={source} />
    </nav>
  )
}

function Entries({ entries, depth, source }: { entries: readonly Entry[]; depth: number; source: Source }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {entries.map((entry) => (
        <li key={entry.path} className="min-w-0">
          {entry.type === 'tree' ? <Folder entry={entry} depth={depth} source={source} /> : <File entry={entry} depth={depth} source={source} />}
        </li>
      ))}
    </ul>
  )
}

const ROW = 'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-panel pe-3 text-start text-meta text-ink hover:bg-surface'
const indent = (depth: number) => ({ paddingInlineStart: `${8 + depth * 16}px` })

function File({ entry, depth, source }: { entry: Entry; depth: number; source: Source }) {
  const current = source.selected === entry.path
  return (
    <button
      type="button"
      aria-current={current ? 'true' : undefined}
      onClick={() => source.onSelect(entry.path)}
      style={indent(depth)}
      className={cn(ROW, current && 'bg-brand-soft font-semibold text-brand-text hover:bg-brand-soft')}
    >
      {/* Room for a folder's chevron, so names line up. */}
      <span aria-hidden className="size-4 shrink-0" />
      <FileIcon aria-hidden className="size-4 shrink-0 text-muted" />
      <span dir="ltr" className="min-w-0 truncate font-mono text-code">
        {nameOf(entry.path)}
      </span>
    </button>
  )
}

function Folder({ entry, depth, source }: { entry: Entry; depth: number; source: Source }) {
  const open = source.expanded.has(entry.path)
  const Icon = open ? FolderOpenIcon : FolderIcon
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => source.onToggle(entry.path)} style={indent(depth)} className={ROW}>
        <ChevronRightIcon aria-hidden className={cn('size-4 shrink-0 text-muted transition-transform', open ? 'rotate-90' : 'rtl:-scale-x-100')} />
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span dir="ltr" className="min-w-0 truncate font-mono text-code">
          {nameOf(entry.path)}
        </span>
      </button>
      {open ? (
        source.index ? (
          <Entries entries={source.index.get(entry.path) ?? []} depth={depth + 1} source={source} />
        ) : (
          <LazyFolder path={entry.path} depth={depth + 1} source={source} />
        )
      ) : null}
    </>
  )
}

/** One level of a folder of a truncated tree, read from GitHub when the folder opens. */
function LazyFolder({ path, depth, source }: { path: string; depth: number; source: Source }) {
  const { t } = useTranslation()
  const query = useRepoTree(source.owner, source.repo, source.gitRef, path)
  const status = useProxyStatus(query)
  const entries = useMemo(() => (query.data ? [...query.data.entries].sort(byKindThenName) : []), [query.data])

  if (status === 'ready') return <Entries entries={entries} depth={depth} source={source} />
  if (status === 'loading') {
    return (
      <div role="status" aria-label={t('code.loadingFolder')} style={indent(depth)} className="flex min-h-11 items-center pe-3">
        <Skeleton className="h-4 w-32" />
      </div>
    )
  }
  return (
    <div style={indent(depth)} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 pe-3">
      <p role="alert" className="m-0 text-meta text-muted">
        {status === 'offline' ? t('states.offline') : status === 'rate-limited' ? t('repo.rateLimited') : t('code.folderError')}
      </p>
      {status === 'error' || status === 'offline' ? (
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          {t('states.retry')}
        </Button>
      ) : null}
    </div>
  )
}
