import { textDirection } from '@shared/rules/direction.ts'
import { linkify } from '@/lib/urls'
import { useUiDir } from '@/lib/useUiDir'

/** A whole caption: its own direction, with its URLs as left-to-right links (SPEC §6.4.1, §9). */
export function Caption({ text }: { text: string }) {
  const uiDir = useUiDir()
  return (
    <p dir={textDirection(text, uiDir)} className="m-0 text-body break-words whitespace-pre-wrap">
      {linkify(text).map((part, i) =>
        part.type === 'link' ? (
          <a key={i} href={part.value} dir="ltr" target="_blank" rel="noopener noreferrer" className="break-all text-brand-text underline">
            {part.value}
          </a>
        ) : (
          part.value
        ),
      )}
    </p>
  )
}
