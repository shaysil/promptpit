import { render, screen } from '@testing-library/react'
import { afterAll, beforeAll, expect, test } from 'vitest'
import App from '@/App'
import { server, sessionHandlers } from '@/data/http/test-server'
import { initI18n } from '@/i18n'

afterAll(() => server.close())

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  server.use(...sessionHandlers())
  await initI18n('en')
})

test('renders the app shell on the feed route', async () => {
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Feed' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'PromptPit' })).toBeInTheDocument()
})
