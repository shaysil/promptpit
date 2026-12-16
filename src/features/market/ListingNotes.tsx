import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useCurrentUser } from '@/data'
import { useListing } from '@/data/market-hooks'
import OutputMarkdown from '@/features/post-card/OutputMarkdown'
import { useUiDir } from '@/lib/useUiDir'

/** The listing's usage notes (MK-spec §5): sanitized Markdown under the post's body. Nothing when there are none. */
export function ListingNotes({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const me = useCurrentUser()
  const notes = useListing(me ? postId : undefined).data?.notes
  if (!notes) return null
  return (
    <section aria-label={t('market.panel.notes')} data-slot="listing-notes" className="flex min-w-0 flex-col gap-1.5 rounded-panel bg-surface px-3.5 py-3">
      <h2 className="m-0 text-small font-semibold text-muted">{t('market.panel.notes')}</h2>
      <div dir={textDirection(notes, uiDir)}>
        <OutputMarkdown markdown={notes} />
      </div>
    </section>
  )
}
