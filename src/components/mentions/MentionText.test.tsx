// Mentions as a reader sees them (PLAN IM.20, IM-spec §4): a link with the person's CURRENT handle, `@unknown` for nobody,
// and no request for a text without a token.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { delay } from 'msw'
import { http } from 'msw/http'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHttpDataLayer, DataProvider, type User } from '@/data'
import { keys } from '@/data/http/keys'
import { ME, PATHS, data, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { Caption } from '@/features/post-card/Caption'
import { initI18n } from '@/i18n'
import { MentionPreview, MentionText } from './MentionText'

const id = (n: number) => `01J00000000000000000000${String(n).padStart(3, '0')}`
const person = (n: number, handle: string, displayName: string): User => ({ ...ME, id: id(n), handle, displayName })
const TOKEN = (n: number) => `<@${id(n)}>`

let people: User[]
let seen: Seen[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  people = [person(1, 'omar', 'Omar Haddad')]
  seen = record()
  server.use(...sessionHandlers(), http.get(`*${PATHS.users}`, () => data(people as never)))
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
})

function show(node: React.ReactNode) {
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <DataProvider layer={createHttpDataLayer({ queryClient: client })}>
        <MemoryRouter>{node}</MemoryRouter>
      </DataProvider>
    </QueryClientProvider>,
  )
  return client
}
const usersAsked = () => seen.filter((r) => r.path === PATHS.users)

describe('MentionText', () => {
  it('turns a token into a profile link with the isolated handle', async () => {
    show(<p>{<MentionText text={`thanks ${TOKEN(1)}!`} />}</p>)
    const link = await screen.findByRole('link', { name: '@omar' })
    expect(link).toHaveAttribute('href', '/u/omar')
    const handle = link.querySelector('bdi')
    expect(handle).toHaveAttribute('dir', 'ltr')
    expect(handle).toHaveTextContent('@omar')
    expect(link.parentElement).toHaveTextContent('thanks @omar!')
  })

  it('gives the link a 44 px hit area and keeps the handle on one line (§10.1)', async () => {
    show(<p>{<MentionText text={`thanks ${TOKEN(1)}!`} />}</p>)
    // jsdom cannot measure the pseudo-element: tests/e2e/post.spec.ts measures it (smallTargets).
    const classes = (await screen.findByRole('link', { name: '@omar' })).className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['hit-area', 'relative', 'whitespace-nowrap']))
  })

  it('shows the CURRENT handle, and follows a change made while it is on screen', async () => {
    const client = show(<p>{<MentionText text={TOKEN(1)} />}</p>)
    expect(await screen.findByRole('link', { name: '@omar' })).toHaveAttribute('href', '/u/omar')
    people = [person(1, 'omar-h', 'Omar Haddad')]
    await act(() => client.invalidateQueries({ queryKey: keys.users }))
    expect(await screen.findByRole('link', { name: '@omar-h' })).toHaveAttribute('href', '/u/omar-h')
    expect(screen.queryByRole('link', { name: '@omar' })).toBeNull()
  })

  it('shows @unknown as plain text, not a link, for a person nobody knows', async () => {
    show(<p>{<MentionText text={`hi ${TOKEN(7)}`} />}</p>)
    await waitFor(() => expect(screen.getByText(/hi/)).toHaveTextContent('hi @unknown'))
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('does not call an unknown person "@unknown" while the people are still arriving', async () => {
    server.use(http.get(`*${PATHS.users}`, async () => (await delay(80), data(people as never))))
    show(<p>{<MentionText text={`hi ${TOKEN(1)}`} />}</p>)
    const para = screen.getByText(/hi/)
    expect(para).toHaveTextContent('hi @…')
    expect(screen.queryByRole('link')).toBeNull()
    expect(await screen.findByRole('link', { name: '@omar' })).toBeInTheDocument()
  })

  it('links the same person twice and keeps the text between', async () => {
    show(<p>{<MentionText text={`${TOKEN(1)} and ${TOKEN(1)}`} />}</p>)
    expect(await screen.findAllByRole('link', { name: '@omar' })).toHaveLength(2)
  })

  it('asks for no people, and needs no data layer, when the text holds no token', () => {
    render(
      <MemoryRouter>
        <p>
          <MentionText text="name@example.com and <@bogus>" />
        </p>
      </MemoryRouter>,
    )
    expect(screen.getByText('name@example.com and <@bogus>')).toBeInTheDocument()
    expect(usersAsked()).toHaveLength(0)
  })

  it('makes web addresses links only when asked, next to a mention', async () => {
    show(<p>{<MentionText links text={`${TOKEN(1)} see https://example.com/a`} />}</p>)
    expect(await screen.findByRole('link', { name: '@omar' })).toBeInTheDocument()
    const url = screen.getByRole('link', { name: 'https://example.com/a' })
    // The 44 px check lets this link through as other people's text (SPEC §10.1); it is how the e2e finds it.
    expect(url).toHaveAttribute('data-slot', 'user-link')
    expect(url).toHaveAttribute('dir', 'ltr')
    expect(url).toHaveAttribute('target', '_blank')
  })
})

describe('MentionPreview', () => {
  it('writes each token as its current @handle, with no link', async () => {
    show(<p data-testid="p">{<MentionPreview text={`cc ${TOKEN(1)}`} />}</p>)
    await waitFor(() => expect(screen.getByTestId('p')).toHaveTextContent('cc @omar'))
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('leaves a text without a token as it is, and asks for no people', () => {
    render(<p data-testid="p">{<MentionPreview text="plain" />}</p>)
    expect(screen.getByTestId('p')).toHaveTextContent('plain')
    expect(usersAsked()).toHaveLength(0)
  })
})

describe('a caption with mentions', () => {
  it('takes its direction from its words only: a Hebrew caption with a Latin handle is right-to-left', async () => {
    show(<Caption text={`תודה רבה ${TOKEN(1)} על העזרה`} />)
    const link = await screen.findByRole('link', { name: '@omar' })
    expect(link.closest('p')).toHaveAttribute('dir', 'rtl')
  })

  it('has the direction of its words without tokens, and asks for no people', () => {
    render(
      <MemoryRouter>
        <Caption text="שלום לכולם" />
      </MemoryRouter>,
    )
    expect(screen.getByText('שלום לכולם')).toHaveAttribute('dir', 'rtl')
    expect(usersAsked()).toHaveLength(0)
  })

  it('an English caption with a mention is left-to-right', async () => {
    show(<Caption text={`good ${TOKEN(1)}`} />)
    const link = await screen.findByRole('link', { name: '@omar' })
    expect(link.closest('p')).toHaveAttribute('dir', 'ltr')
  })

  it('a caption that is only a mention takes the page direction', async () => {
    await initI18n('he')
    try {
      show(<Caption text={TOKEN(1)} />)
      const link = await screen.findByRole('link', { name: '@omar' })
      expect(link.closest('p')).toHaveAttribute('dir', 'rtl')
    } finally {
      await initI18n('en')
    }
  })
})
