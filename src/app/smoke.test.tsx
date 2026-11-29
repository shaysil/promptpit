import { render, screen } from '@testing-library/react'
import { beforeAll, expect, test } from 'vitest'
import App from '@/App'
import { initI18n } from '@/i18n'

beforeAll(async () => {
  await initI18n('en')
})

test('renders the app shell on the feed route', async () => {
  render(<App />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Feed' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'PromptPit' })).toBeInTheDocument()
})
