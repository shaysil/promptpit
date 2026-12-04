import { buttonVariants } from '@/components/ui/button'

/**
 * Static fallback for when i18n failed twice. It depends on nothing that can have failed: no i18n, no
 * router, no providers. The English and Hebrew strings are hard-coded on purpose, a deliberate exception
 * to the "every UI string goes through i18n" rule, because the i18n system is what failed.
 */
export function InitFailureFallback() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-prose flex-col items-start justify-center gap-4 bg-bg p-6 text-ink">
      <h1 className="flex flex-col gap-1 text-2xl font-extrabold">
        <span lang="en" dir="ltr">
          Something went wrong loading PromptPit.
        </span>{' '}
        <span lang="he" dir="rtl">
          משהו השתבש בטעינת PromptPit.
        </span>
      </h1>
      <button type="button" className={buttonVariants()} onClick={() => location.reload()}>
        <span lang="en" dir="ltr">
          Reload
        </span>{' '}
        <span aria-hidden="true">/</span>{' '}
        <span lang="he" dir="rtl">
          טעינה מחדש
        </span>
      </button>
    </main>
  )
}
