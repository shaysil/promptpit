// "Live this week" in one line sits above the posts, so with the first-content gate shut it still reads at once: arriving
// after the posts would push the feed down (SPEC §10.2).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { createHttpDataLayer, DataProvider } from '@/data'
import { PATHS, data, page, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { http } from 'msw/http'
import { initI18n } from '@/i18n'
import { armFirstContentGate, markFirstContent } from '@/lib/first-content'
import { LiveRow } from './LiveRow'

let seen: Seen[]
beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  seen = record()
  server.use(...sessionHandlers(), http.get(`*${PATHS.feed}`, () => data(page([]) as never)))
})
afterEach(() => {
  markFirstContent()
  server.resetHandlers()
  server.events.removeAllListeners()
})

it('reads the projects page while the gate is shut', async () => {
  armFirstContentGate()
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={createHttpDataLayer({ queryClient, demoEnabled: false })}>
        <MemoryRouter>
          <LiveRow />
        </MemoryRouter>
      </DataProvider>
    </QueryClientProvider>,
  )
  await expect.poll(() => seen.some((s) => s.path.startsWith(PATHS.feed) && s.path.includes('filter=projects'))).toBe(true)
})
