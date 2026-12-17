// The two market alerts (MK-spec §4): "saved" grouped like likes, "rated" with its stars and the first line of the review.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it } from 'vitest'
import type { NotificationWire } from '@shared/data-api.ts'
import i18n, { initI18n } from '@/i18n'
import { createHttpDataLayer, DataProvider } from '@/data'
import { OTHER } from '@/data/http/test-server'
import type { Notification, User } from '@/data/types'
import { isolate } from '@/lib/bidi'
import { AlertItem } from './AlertItem'
import { describeNotification } from './describe'

beforeAll(async () => {
  await initI18n('en')
  await i18n.loadLanguages('he')
})

const person = (id: string, displayName: string): User => ({ ...OTHER, id, handle: id, displayName })
const [omar, maya, ben] = [person('omar', 'Omar'), person('maya', 'Maya'), person('ben', 'Ben')]
const wire = (type: NotificationWire['type'], actors: User[], extra: Partial<NotificationWire> = {}): NotificationWire => ({
  id: 'n1',
  recipientId: 'me',
  type,
  actorIds: actors.map((a) => a.id),
  postId: 'p9',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
})
const say = (n: Notification, actors: User[], lng: string) => {
  const { key, values } = describeNotification(n, actors, {})
  return i18n.t(key as never, { ...values, lng }) as unknown as string
}

describe('the saved alert sentence', () => {
  const saved = (actors: User[]) => wire('listing_saved', actors)
  it('names one, two, then the first and the others (English)', () => {
    expect(say(saved([omar]), [omar], 'en')).toBe(`${isolate('Omar')} saved your listing`)
    expect(say(saved([omar, maya]), [omar, maya], 'en')).toBe(`${isolate('Omar')} and ${isolate('Maya')} saved your listing`)
    expect(say(saved([omar, maya, ben]), [omar, maya, ben], 'en')).toBe(`${isolate('Omar')} and 2 others saved your listing`)
    expect(say(saved([omar, maya, ben, ben]), [omar, maya, ben, ben], 'en')).toBe(`${isolate('Omar')} and 3 others saved your listing`)
  })
  it('takes the Hebrew forms one, two and other for the people besides the first', () => {
    const three = say(saved([omar, maya, ben]), [omar, maya, ben], 'he')
    expect(three).toContain('ועוד שניים')
    expect(say(saved([omar, maya]), [omar, maya], 'he')).toContain(isolate('Maya'))
    expect(say(saved([omar, maya, ben, ben]), [omar, maya, ben, ben], 'he')).toContain('ועוד 3')
    expect(say(saved([omar]), [omar], 'he')).toContain('הפריט')
  })
})

function row(alert: NotificationWire, actors: User[]) {
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <MemoryRouter>
          <ul>
            <AlertItem alert={alert} actors={actors} onOpen={() => {}} />
          </ul>
        </MemoryRouter>
      </DataProvider>
    </QueryClientProvider>,
  )
  return screen.getByRole('listitem')
}

describe('the market alert rows', () => {
  it('a saved alert opens the post', () => {
    const li = row(wire('listing_saved', [omar, maya]), [omar, maya])
    expect(within(li).getByRole('link')).toHaveAttribute('href', '/p/p9')
  })

  it('a rated alert shows the stars with a name, the first line of the review, and opens the reviews', () => {
    const li = row(wire('listing_reviewed', [omar], { stars: 4, quote: 'Works well' }), [omar])
    const link = within(li).getByRole('link')
    expect(link).toHaveAttribute('href', '/p/p9#reviews')
    expect(link).toHaveTextContent(`${isolate('Omar')} rated your listing`)
    expect(within(li).getByRole('img', { name: '4 stars out of 5' })).toBeInTheDocument()
    // The stars sit outside the link, so the link names them as its description (a screen reader reads both).
    expect(link).toHaveAttribute('aria-describedby', within(li).getByRole('img', { name: '4 stars out of 5' }).id)
    expect(within(li).getByText('Works well')).toBeInTheDocument()
  })

  it('says one star in the singular, and shows no stars when the rating is gone', () => {
    const one = row(wire('listing_reviewed', [omar], { stars: 1 }), [omar])
    expect(within(one).getByRole('img', { name: '1 star out of 5' })).toBeInTheDocument()
  })

  it('names the stars in Hebrew with the one, two and other forms', async () => {
    await i18n.changeLanguage('he')
    try {
      const names = ['כוכב אחד מתוך 5', 'שני כוכבים מתוך 5', '4 כוכבים מתוך 5']
      for (const [i, stars] of ([1, 2, 4] as const).entries()) {
        const { unmount } = render(<></>)
        unmount()
        const li = row(wire('listing_reviewed', [omar], { stars }), [omar])
        const img = within(li).getByRole('img', { name: names[i] })
        expect(within(li).getByRole('link')).toHaveAttribute('aria-describedby', img.id)
        cleanup()
      }
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('a read alert whose rating was removed has no stars', () => {
    const li = row(wire('listing_reviewed', [omar], { readAt: '2026-01-02T00:00:00.000Z' }), [omar])
    expect(within(li).queryByRole('img')).toBeNull()
  })
})
