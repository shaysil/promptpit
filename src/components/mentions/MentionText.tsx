// A stored text (a caption, a comment) as a reader sees it (IM-spec §4): each `<@USER_ID>` token is a link `@handle` to the
// person's profile, with their CURRENT handle, so a handle change never leaves a stale name; a person nobody knows is plain
// `@unknown`. The pure rules are in shared/rules/mentions.ts. The people are read only for a text that holds a token, so a
// caption without one costs no request and needs no data layer.
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { MENTION_TOKEN_RE, deserialize, displayText } from '@shared/rules/mentions.ts'
import { linkify } from '@/lib/urls'
import { useMentionNames } from './mention-people'

/** Shown for a mention while the people are on their way: not a link, never "@unknown". */
const PENDING = '…'

const hasToken = (text: string): boolean => text.search(MENTION_TOKEN_RE) !== -1

/** A run of plain text; with `links` its web addresses are left-to-right links that open in a new tab (SPEC §6.4.1). */
function Plain({ text, links }: { text: string; links: boolean }): ReactNode {
  if (!links) return text
  return linkify(text).map((part, i) =>
    part.type === 'link' ? (
      <a key={i} data-slot="user-link" href={part.value} dir="ltr" target="_blank" rel="noopener noreferrer" className="break-all text-brand-text underline">
        {part.value}
      </a>
    ) : (
      <Fragment key={i}>{part.value}</Fragment>
    ),
  )
}

function WithMentions({ text, links }: { text: string; links: boolean }) {
  const { ready, handleOf } = useMentionNames()
  const view = deserialize(text, ready ? handleOf : () => PENDING)
  const parts: ReactNode[] = []
  let at = 0
  for (const range of view.ranges) {
    if (range.start > at) parts.push(<Plain key={`t${at}`} text={view.text.slice(at, range.start)} links={links} />)
    const handle = view.text.slice(range.start + 1, range.end)
    // One line (a handle must not break at its hyphen) with the shared 44 px hit area (§10.1), which grows over the lines around
    // it without changing how the paragraph looks.
    parts.push(
      ready ? (
        <Link key={`m${range.start}`} to={`/u/${encodeURIComponent(handle)}`} className="relative font-semibold whitespace-nowrap text-brand-text hit-area hover:underline focus-visible:underline">
          <bdi dir="ltr">@{handle}</bdi>
        </Link>
      ) : (
        <bdi key={`m${range.start}`} dir="ltr" className="text-muted">
          @{handle}
        </bdi>
      ),
    )
    at = range.end
  }
  if (at < view.text.length) parts.push(<Plain key={`t${at}`} text={view.text.slice(at)} links={links} />)
  return <>{parts}</>
}

/**
 * The inline content of a caption or comment. The parent element sets `dir` from `textDirection` of the STORED text (which
 * ignores tokens); each `@handle` is isolated (`<bdi dir="ltr">`) so a Latin handle keeps its order inside Hebrew.
 */
export function MentionText({ text, links = false }: { text: string; links?: boolean }) {
  if (!hasToken(text)) return <Plain text={text} links={links} />
  return <WithMentions text={text} links={links} />
}

function PreviewText({ text }: { text: string }) {
  const { ready, handleOf } = useMentionNames()
  return <>{displayText(text, ready ? handleOf : () => PENDING)}</>
}

/** Plain text for a place that cannot hold a link (an alert's quote, a clamped preview): each token as `@handle`. */
export function MentionPreview({ text }: { text: string }) {
  if (!hasToken(text)) return <>{text}</>
  return <PreviewText text={text} />
}
