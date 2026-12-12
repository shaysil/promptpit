// The composer's preview under the Link field, offline and in Hebrew (SPEC §6.6): the plain row and the note, both
// read from the Hebrew strings, with the address kept left to right.
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DataProvider, createHttpDataLayer } from '@/data'
import { record, server } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import he from '@/i18n/he.json'
import { LinkPreviewBox } from './LinkPreviewBox'

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('he')
})
afterAll(async () => {
  server.close()
  await initI18n('en')
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  onlineManager.setOnline(true)
})

describe('LinkPreviewBox offline, in Hebrew', () => {
  it('shows the plain row and the Hebrew note, and asks the server for nothing', async () => {
    onlineManager.setOnline(false)
    const seen = record()
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient })}>
          <LinkPreviewBox value="https://articles.example.com/prompt-patterns" />
        </DataProvider>
      </QueryClientProvider>,
    )
    const note = await screen.findByText(he.composer.link.offline, {}, { timeout: 3000 })
    expect(note).toHaveAttribute('role', 'status')
    expect(note.textContent).not.toMatch(/[A-Za-z]/)
    expect(screen.getByText('articles.example.com')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://articles.example.com/prompt-patterns')
    expect(seen).toEqual([])
  })
})
