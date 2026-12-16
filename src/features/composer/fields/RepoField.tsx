import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { useRepoInfo } from '@/data'
import { RepoCard } from '@/features/github/RepoCard'
import { openExternal } from '@/lib/openExternal'
import { repoRefFromUrl, type ErrorKey } from '../validate'
import { Field } from './Field'

/** The address is read this long after the last keystroke (SPEC §6.4.2). */
export const REPO_DEBOUNCE_MS = 400

export function useDebounced(value: string, ms: number): string {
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
  /** Called with the lower-case `owner/name` when GitHub finds a live site for it, else with null. */
  onLiveDetected?(fullName: string | null): void
}

/**
 * The GitHub repository of a Link or Prompt post (SPEC §6.4.2). Once the address names a repository (read 400 ms after
 * typing stops) the live project card shows it with the live site GitHub found (§6.5.2). Only when GitHub has answered
 * and found none (or could not answer) is the optional author live-site field offered.
 */
export function RepoField({
  value,
  withInput,
  error,
  onChange,
  onBlur,
  liveUrl,
  liveError,
  onLiveUrlChange,
  onLiveUrlBlur,
  onLiveDetected,
}: RepoFieldProps) {
  const { t } = useTranslation()
  const repo = repoRefFromUrl(useDebounced(value, REPO_DEBOUNCE_MS))
  // The card reads the same query, so this sends nothing more.
  const info = useRepoInfo(repo?.owner ?? '', repo?.name ?? '')
  // Asked once GitHub has answered without a live site, failed, or cannot be asked now (offline: the query is paused).
  const askLive = repo !== null && (!info.isPending || info.fetchStatus === 'paused') && !info.data?.live
  const detected = repo && info.data?.live ? `${repo.owner}/${repo.name}`.toLowerCase() : null
  // GitHub's live site wins (§6.5.2): an author site typed before is cleared, and the hidden field is never sent.
  useEffect(() => {
    onLiveDetected?.(detected)
    if (detected && liveUrl) onLiveUrlChange('')
  }, [detected, liveUrl, onLiveDetected, onLiveUrlChange])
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
          <span className="sr-only">{t('composer.repo.detected')}</span>
          <RepoCard
            key={`${repo.owner}/${repo.name}`.toLowerCase()}
            mode="live"
            repo={repo}
            compact
            className="bg-panel"
            onViewCode={() => openExternal(repo.url)}
            onOpenLive={openExternal}
          />
          {askLive ? (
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
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
