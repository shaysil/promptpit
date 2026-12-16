import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { MarketPage } from './MarketPage'

describe('MarketPage shell', () => {
  beforeAll(async () => {
    await initI18n('en')
  })
  afterEach(async () => {
    await initI18n('en')
  })

  it('shows the Market title and the document title', () => {
    render(<MarketPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Market' })).toBeInTheDocument()
    expect(document.title).toBe('Market | PromptPit')
  })

  it('shows the Hebrew title and the document title', async () => {
    await initI18n('he')
    render(<MarketPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'שוק' })).toBeInTheDocument()
    expect(document.title).toBe('שוק | PromptPit')
  })
})
