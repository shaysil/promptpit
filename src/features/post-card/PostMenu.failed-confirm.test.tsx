// A confirm dialog whose chunk cannot load: Delete says so in a toast, the dialog does not open late, and the post stays
// (SPEC §10.2). The module loads once per file, so this case has its own file.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ToasterHost } from '@/components/ToasterHost'
import { createHttpDataLayer, DataProvider } from '@/data'
import { PATHS, data, page, post, ME, OTHER, server, sessionHandlers } from '@/data/http/test-server'
import { ThemeProvider } from '@/design/theme'
import { PostFeed } from '@/features/feed/PostFeed'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'

vi.mock('@/components/ConfirmDialog', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
afterEach(() => server.resetHandlers())

describe('PostMenu when the confirm dialog cannot load', () => {
  it('toasts, opens no dialog, and removes nothing', async () => {
    server.use(
      ...sessionHandlers(),
      http.get(`*${PATHS.feed}`, () => data(page([post('p1', { caption: 'First words' })], { authors: { me: ME, u2: OTHER } }) as never)),
      http.get(`*${PATHS.postLike}`, () => data({ liked: false })),
      http.get(`*${PATHS.user}`, () => data(ME as never)),
      http.get(`*${PATHS.models}`, () => data([])),
    )
    const queryClient = new QueryClient()
    const router = createMemoryRouter([{ path: '/', element: <PostFeed tab="everyone" filter="all" /> }])
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient })}>
          <ThemeProvider>
            <RouterProvider router={router} />
            <ToasterHost />
          </ThemeProvider>
        </DataProvider>
      </QueryClientProvider>,
    )
    const card = (await screen.findByText('First words')).closest('article')!
    await userEvent.click(within(card).getByRole('button', { name: en.post.more }))
    await userEvent.click(await screen.findByRole('menuitem', { name: en.post.delete }))
    expect(await screen.findByText(en.common.actionFailed)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(card).getByRole('button', { name: en.post.more })).toBeInTheDocument()
  })
})
