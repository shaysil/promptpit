// View code on a post card opens the code viewer as an overlay of the current page (PLAN M6.6, SPEC §6.5.4, §6.1):
// `?view=code&post=<id>`, so Back closes it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHttpDataLayer, DataProvider } from '@/data'
import { data, githubHandlers, OTHER, PATHS, post, server, sessionHandlers } from '@/data/http/test-server'
import type { Post } from '@/data/types'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { PostCard } from './PostCard'

const repo = { owner: 'o', name: 'app', url: 'https://github.com/o/app' }
const POSTS: Post[] = [
  post('link-1', { authorId: 'u2', type: 'link', url: repo.url, repo } as Partial<Post>),
  post('prompt-1', { authorId: 'u2', type: 'prompt', prompt: 'Build it', repo } as Partial<Post>),
]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  server.use(
    ...sessionHandlers(),
    ...githubHandlers(),
    http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
    http.get(`*${PATHS.user}`, () => data(OTHER as never)),
  )
})
afterEach(() => server.resetHandlers())

function open(card: Post) {
  const queryClient = new QueryClient()
  const router = createMemoryRouter([{ path: '/', element: <PostCard post={card} /> }], { initialEntries: ['/?tab=friends'] })
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient })}>
        <RouterProvider router={router} />
      </DataProvider>
    </QueryClientProvider>,
  )
  return router
}

describe('View code on a post card', () => {
  it.each(POSTS.map((p) => [p.type, p] as const))('on a %s post opens the code viewer for that post', async (_type, card) => {
    const user = userEvent.setup()
    const router = open(card)
    const article = await screen.findByRole('article')
    await user.click(await within(article).findByRole('button', { name: en.repo.viewCode }))
    expect(router.state.location.pathname).toBe('/')
    expect(new URLSearchParams(router.state.location.search).get('view')).toBe('code')
    expect(new URLSearchParams(router.state.location.search).get('post')).toBe(card.id)
    // The page's own parameters stay.
    expect(router.state.location.search).toBe(`?tab=friends&view=code&post=${card.id}`)
  })
})
