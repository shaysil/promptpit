import { textDirection } from '@shared/rules/direction.ts'
import { MentionText } from '@/components/mentions/MentionText'
import { useUiDir } from '@/lib/useUiDir'

/**
 * A whole caption: its own direction (read from the stored text, which the rule reads without mention tokens), with its
 * URLs as left-to-right links and its mentions as links to the people's profiles (SPEC §6.4.1, §9, IM-spec §4).
 */
export function Caption({ text }: { text: string }) {
  const uiDir = useUiDir()
  return (
    <p dir={textDirection(text, uiDir)} className="m-0 text-body break-words whitespace-pre-wrap">
      <MentionText text={text} links />
    </p>
  )
}
