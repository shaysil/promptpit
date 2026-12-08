// The output as sanitized Markdown with tables (SPEC §6.4.3, CLEAN-PASS §2). Loaded lazily (PostBody.tsx), so the
// Markdown stack stays out of the other screens. Raw HTML is never rendered.
import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import Markdown, { type Components, type ExtraProps } from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

/** Without react-markdown's `node` prop, which must not reach the DOM. */
function dom<T extends ExtraProps>({ node: _node, ...props }: T) {
  return props
}

const LINK = 'break-words text-brand-text underline'

function Heading(props: ComponentProps<'h3'> & ExtraProps) {
  return <h3 {...dom(props)} className="text-name" />
}

const components: Components = {
  a: (props) => {
    const { href, children, ...rest } = dom(props)
    // Footnote jumps stay in the page.
    const external = href && !href.startsWith('#') ? { target: '_blank', rel: 'noopener noreferrer' } : {}
    return (
      <a {...rest} {...external} href={href} className={LINK}>
        {children}
      </a>
    )
  },
  // An image would load from any address the author pasted, so it is a link instead.
  img: ({ src, alt }) =>
    typeof src === 'string' && src ? (
      <a href={src} target="_blank" rel="noopener noreferrer" className={LINK}>
        {alt || src}
      </a>
    ) : (
      <>{alt}</>
    ),
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  ul: (props) => <ul {...dom(props)} className="list-disc ps-5" />,
  ol: (props) => <ol {...dom(props)} className="list-decimal ps-5" />,
  blockquote: (props) => <blockquote {...dom(props)} className="border-s-2 border-line-strong ps-3 text-muted" />,
  pre: (props) => <pre {...dom(props)} dir="ltr" className="overflow-x-auto rounded-panel bg-bg p-3 text-start" />,
  code: (props) => <code {...dom(props)} dir="ltr" className="font-mono text-code" />,
  table: (props) => (
    <div data-slot="table-scroll" className="max-w-full overflow-x-auto">
      <table {...dom(props)} className="w-full border-collapse text-meta" />
    </div>
  ),
  th: (props) => <th {...dom(props)} className="border-b border-line py-1.5 pe-3 text-start font-semibold whitespace-nowrap" />,
  td: (props) => <td {...dom(props)} className="border-b border-line py-1.5 pe-3 text-start whitespace-nowrap" />,
}

export default function OutputMarkdown({ markdown }: { markdown: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={components}
        remarkRehypeOptions={{
          footnoteLabel: t('markdown.footnotes'),
          footnoteBackLabel: (n: number) => t('markdown.footnoteBack', { n: n + 1 }),
        }}
      >
        {markdown}
      </Markdown>
    </div>
  )
}
