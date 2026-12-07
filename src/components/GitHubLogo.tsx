import { siGithub } from 'simple-icons'
import { cn } from '@/lib/utils'

/** The GitHub mark (SPEC §6.5.3: from simple-icons, lucide has no brand icons). Decorative and never mirrored. */
export function GitHubLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={cn('size-4 shrink-0 fill-current', className)}>
      <path d={siGithub.path} />
    </svg>
  )
}
