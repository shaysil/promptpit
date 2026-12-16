import { useEffect, useId, useMemo, useState } from 'react'
import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { textDirection } from '@shared/rules/direction.ts'
import { useUiDir } from '@/lib/useUiDir'
import type { ListingDraft } from '@shared/domain/types.ts'
import { charCount } from '@shared/domain/limits.ts'
import { LISTING_CATEGORIES, MARKET, normalizeTag } from '@shared/rules/market.ts'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useTagSuggestions } from '@/data/market-hooks'
import { Counter, Field } from '@/features/composer/fields/Field'
import { Suggest } from '@/features/composer/fields/Suggest'
import type { ErrorKey } from '@/features/composer/validate'

export type ListingFieldName = 'title' | 'category' | 'tags' | 'notes'

interface ListingFieldsProps {
  value: ListingDraft
  onChange(next: ListingDraft): void
  /** The repository is a GitHub template, so the Templates category is on offer. */
  isTemplate: boolean
  /** The messages of the fields the person has visited. */
  errors: Partial<Record<ListingFieldName, ErrorKey>>
  /** A field was left (so its message may show). */
  touch?(name: ListingFieldName): void
  /** Only the fields, with no switch and no frame: the listing dialog (the switch is the dialog itself). */
  bare?: boolean
}

/** Waits for the typing to stop before the tag suggestions are asked for. */
function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

/**
 * "List in the market" (MK-spec §2): a switch, and under it, when on, the title, category, tags and notes of the listing.
 * The composer sends them with the post, so Post waits until they are valid. Nothing is asked of the server while the switch is off.
 */
export function ListingFields({ value, onChange, isTemplate, errors, touch, bare = false }: ListingFieldsProps) {
  const { t } = useTranslation()
  const id = useId()
  const set = (patch: Partial<ListingDraft>) => onChange({ ...value, ...patch })
  const titleLength = charCount(value.title.trim())
  const notesLength = charCount(value.notes.trim())

  return (
    <section
      aria-labelledby={bare ? undefined : `${id}-switch`}
      className={bare ? 'flex min-w-0 flex-col gap-4' : 'flex min-w-0 flex-col gap-4 rounded-panel border border-line p-3.5'}
    >
      {bare ? null : (
        <div className="flex items-center gap-3">
          <span id={`${id}-switch`} className="min-w-0 flex-1 text-label text-ink">
            {t('composer.listing.switch')}
          </span>
          <Switch aria-labelledby={`${id}-switch`} checked={value.on} onCheckedChange={(on) => set({ on })} />
        </div>
      )}
      {bare || value.on ? (
        <>
          <Field
            label={t('composer.listing.title')}
            error={errors.title ? t(errors.title, { max: MARKET.titleMax }) : undefined}
            aside={titleLength >= MARKET.titleMax * 0.8 ? <Counter count={titleLength} max={MARKET.titleMax} /> : undefined}
          >
            {(props) => (
              <Input {...props} dir="auto" autoComplete="off" value={value.title} onChange={(event) => set({ title: event.target.value })} onBlur={() => touch?.('title')} />
            )}
          </Field>
          <Field label={t('composer.listing.category')} error={errors.category ? t(errors.category) : undefined}>
            {(props) => (
              <select
                {...props}
                value={value.category}
                onChange={(event) => set({ category: event.target.value as ListingDraft['category'] })}
                onBlur={() => touch?.('category')}
                className="h-12 w-full min-w-0 rounded-panel border border-input bg-bg px-3 text-base text-ink aria-invalid:border-[1.5px] aria-invalid:border-danger"
              >
                <option value="">{t('composer.error.listingCategory')}</option>
                {LISTING_CATEGORIES.filter((category) => category !== 'templates' || isTemplate).map((category) => (
                  <option key={category} value={category}>
                    {t(`market.category.${category}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <TagsField tags={value.tags} error={errors.tags} onChange={(tags) => set({ tags })} onBlur={() => touch?.('tags')} />
          <Field
            label={t('composer.listing.notes')}
            error={errors.notes ? t(errors.notes, { max: MARKET.notesMax }) : undefined}
            aside={notesLength >= MARKET.notesMax * 0.8 ? <Counter count={notesLength} max={MARKET.notesMax} /> : undefined}
          >
            {(props) => (
              <Textarea
                {...props}
                dir="auto"
                rows={3}
                value={value.notes}
                onChange={(event) => set({ notes: event.target.value })}
                onBlur={() => touch?.('notes')}
                className="max-h-[40dvh] min-h-24 overflow-y-auto"
              />
            )}
          </Field>
        </>
      ) : null}
    </section>
  )
}

interface TagsFieldProps {
  tags: readonly string[]
  error?: ErrorKey
  onChange(tags: string[]): void
  onBlur(): void
}

/** The tags: chips for those added, and a field that adds the typed one with Enter or a comma, with the known tags as suggestions. */
function TagsField({ tags, error, onChange, onBlur }: TagsFieldProps) {
  const { t } = useTranslation()
  const uiDir = useUiDir()
  const [text, setText] = useState('')
  // What the last try to add said: the text is not a tag, or the fifth tag is already there.
  const [refused, setRefused] = useState<'invalid' | 'full'>()
  const prefix = useDebounced(normalizeTag(text) ?? '', 200)
  const suggested = useTagSuggestions(prefix)
  const options = useMemo(
    () => (prefix && prefix === (normalizeTag(text) ?? '') ? (suggested.data ?? []).map((s) => s.tag).filter((tag) => !tags.includes(tag)) : []),
    [prefix, text, suggested.data, tags],
  )

  function add(raw: string) {
    if (!raw.trim()) return
    const tag = normalizeTag(raw)
    if (tag === null) return setRefused('invalid')
    if (!tags.includes(tag)) {
      if (tags.length >= MARKET.tagsMax) return setRefused('full')
      onChange([...tags, tag])
    }
    setText('')
    setRefused(undefined)
  }

  const message = error ? t(error) : refused === 'invalid' ? t('composer.error.tagInvalid') : refused === 'full' ? t('composer.listing.tagsFull', { max: MARKET.tagsMax }) : undefined
  return (
    <Suggest
      label={t('composer.listing.tags')}
      listLabel={t('composer.listing.tags')}
      value={text}
      options={options}
      error={message}
      hint={t('composer.listing.tagsFull', { max: MARKET.tagsMax })}
      onChange={(next) => {
        setText(next)
        setRefused(undefined)
      }}
      onPick={add}
      onCommit={() => add(text)}
      onBlur={() => {
        add(text)
        onBlur()
      }}
      before={
        tags.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {tags.map((tag) => (
              <li key={tag} className="flex h-8 items-center gap-1 rounded-pill bg-surface ps-3 pe-1 text-small text-ink">
                <bdi dir={textDirection(tag, uiDir)}>{tag}</bdi>
                <button
                  type="button"
                  aria-label={t('composer.listing.removeTag', { tag })}
                  onClick={() => onChange(tags.filter((other) => other !== tag))}
                  className="hit-area flex size-6 items-center justify-center rounded-pill text-muted hover:bg-line"
                >
                  <XIcon aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null
      }
    />
  )
}
