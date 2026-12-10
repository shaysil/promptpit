import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GitHubLogo } from '@/components/GitHubLogo'
import { Input } from '@/components/ui/input'
import { repoRefFromUrl, type ErrorKey } from '../validate'
import { Field } from './Field'

/** The address is read this long after the last keystroke (SPEC §6.4.2). */
export const REPO_DEBOUNCE_MS = 400

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

interface RepoFieldProps {
  /** The address that may name a repository: this field's own, or the Link post's URL. */
  value: string
  /** Shows the repository address input (a Prompt post); a Link post already has its own URL field. */
  withInput?: boolean
  error?: ErrorKey
  onChange(value: string): void
  onBlur(): void
  liveUrl: string
  liveError?: ErrorKey
  onLiveUrlChange(value: string): void
  onLiveUrlBlur(): void
}

/**
 * The GitHub repository of a Link or Prompt post (SPEC §6.4.2). Once the address names a repository (read 400 ms after
 * typing stops) a small tile shows it, and an optional field takes the live site. Until the GitHub routes arrive (M6)
 * no live site is ever found, so that field is always offered.
 */
export function RepoField({ value, withInput, error, onChange, onBlur, liveUrl, liveError, onLiveUrlChange, onLiveUrlBlur }: RepoFieldProps) {
  const { t } = useTranslation()
  const repo = repoRefFromUrl(useDebounced(value, REPO_DEBOUNCE_MS))
  return (
    <div className="flex flex-col gap-3">
      {withInput ? (
        <Field label={t('composer.repo.label')} error={error ? t(error) : undefined}>
          {(props) => (
            <Input
              {...props}
              type="url"
              inputMode="url"
              dir="ltr"
              autoComplete="off"
              value={value}
              placeholder="https://github.com/owner/name"
              onChange={(event) => onChange(event.target.value)}
              onBlur={onBlur}
            />
          )}
        </Field>
      ) : null}
      {repo ? (
        // A dark dialog is `--surface` too, so there the box gets the inputs' border.
        <div
          data-slot="repo-detected"
          className="flex flex-col gap-3 rounded-panel bg-surface p-3 dark:border dark:border-line-strong"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {/* The Repo tile of the composer card's shortcuts (NETWORK §3): a sky square with the GitHub logo. */}
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-panel bg-tint-sky text-on-tint">
              <GitHubLogo className="size-4" />
            </span>
            <span className="sr-only">{t('composer.repo.detected')}</span>
            <span dir="ltr" className="min-w-0 font-mono text-code break-all">
              {repo.owner}/{repo.name}
            </span>
          </div>
          <Field label={t('composer.repo.noLive')} error={liveError ? t(liveError) : undefined}>
            {(props) => (
              <Input
                {...props}
                type="url"
                inputMode="url"
                dir="ltr"
                autoComplete="off"
                value={liveUrl}
                placeholder="https://"
                onChange={(event) => onLiveUrlChange(event.target.value)}
                onBlur={onLiveUrlBlur}
              />
            )}
          </Field>
        </div>
      ) : null}
    </div>
  )
}
