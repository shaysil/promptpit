// The reaction alert row (UX-spec §8.7): the glyph is for the eyes, the reaction's name is what a screen reader reads.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { NotificationWire } from '@shared/data-api.ts'
import { createHttpDataLayer, DataProvider } from '@/data'
import { OTHER } from '@/data/http/test-server'
import type { User } from '@/data/types'
import { isolate } from '@/lib/bidi'
import he from '@/i18n/he.json'
import { initI18n } from '@/i18n'
import { AlertItem } from './AlertItem'

beforeAll(async () => {
  await initI18n('en')
})
afterEach(async () => {
  await initI18n('en')
})

const omar: User = { ...OTHER, id: 'omar', handle: 'omar', displayName: 'Omar' }
const wire = (extra: Partial<NotificationWire>): NotificationWire => ({
  id: 'n1',
  recipientId: 'me',
  type: 'like',
  actorIds: ['omar'],
  postId: 'p9',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
})

function row(alert: NotificationWire) {
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <MemoryRouter>
          <ul>
            <AlertItem alert={alert} actors={[omar]} onOpen={() => {}} />
          </ul>
        </MemoryRouter>
      </DataProvider>
    </QueryClientProvider>,
  )
  return within(screen.getByRole('listitem')).getByRole('link')
}
const strip = (text: string) => text.replace(/[\u2068\u2069]/g, '')

describe('reaction alert row', () => {
  it('names the reaction in the link name and draws the glyph apart, aria-hidden', () => {
    const link = row(wire({ reaction: 'laugh' }))
    expect(link).toHaveAccessibleName(`${isolate('Omar')} reacted ${isolate('Haha')} to your post`)
    expect(strip(link.textContent!)).toContain('\u{1F602}')
    const glyph = link.querySelector('[aria-hidden]')!
    expect(glyph).toHaveClass('font-emoji')
    expect(glyph.textContent).toBe('\u{1F602}')
  })

  it('has the Hebrew name, with the glyph in place', async () => {
    await initI18n('he')
    const link = row(wire({ reaction: 'fire' }))
    expect(link).toHaveAccessibleName(he.alerts.reaction.single.replace('{{a}}', isolate('Omar')).replace('{{glyph}}', isolate(he.reactions.name.fire)))
    expect(link.querySelector('[aria-hidden]')!.textContent).toBe('\u{1F525}')
  })

  it('a mixed or plain alert has no glyph at all', () => {
    expect(row(wire({ reaction: 'mixed' })).querySelector('[aria-hidden]')).toBeNull()
  })
})
