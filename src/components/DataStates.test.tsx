import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { act } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n, initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import he from '@/i18n/he.json'
import { EmptyState, ErrorState, OfflineState } from './DataStates'

beforeAll(async () => {
  await initI18n('en')
})

const pit = (container: HTMLElement) => container.querySelectorAll('svg[data-expression]')
// The Pit is a lazy chunk (SPEC §10.2) with an empty box in its place: wait for the drawing before the box is read.
const drawn = (container: HTMLElement, count = 1) =>
  waitFor(() => expect(container.querySelectorAll('svg[data-expression] [data-pit="body"]')).toHaveLength(count))

describe('DataStates', () => {
  it('renders as before without a mascot', () => {
    const retry = vi.fn()
    const { container } = render(
      <>
        <OfflineState />
        <ErrorState onRetry={retry} />
      </>,
    )
    expect(pit(container)).toHaveLength(0)
    expect(screen.getByText(en.states.offline)).toBeInTheDocument()
    expect(screen.queryByText(en.states.offlineHint)).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(en.states.loadError)
    expect(screen.getByRole('button', { name: en.states.retry })).toBeInTheDocument()
  })

  it('shows the offline Pit with its hint and a secondary Retry', async () => {
    const retry = vi.fn()
    const { container } = render(<OfflineState mascot="offline" onRetry={retry} />)
    await drawn(container)
    const art = pit(container)
    expect(art).toHaveLength(1)
    expect(art[0]).toHaveAttribute('data-expression', 'offline')
    expect(art[0]).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText(en.states.offline)).toBeInTheDocument()
    expect(screen.getByText(en.states.offlineHint)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: en.states.retry }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('shows the error Pit with Retry and no explanation', async () => {
    const retry = vi.fn()
    const { container } = render(<ErrorState mascot="error" onRetry={retry} />)
    await drawn(container)
    expect(pit(container)[0]).toHaveAttribute('data-expression', 'error')
    expect(screen.getByRole('alert')).toHaveTextContent(en.states.loadError)
    await userEvent.click(screen.getByRole('button', { name: en.states.retry }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('lays an empty state out as Pit, a title, one explanation and one action', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmptyState mascot="rest" title="Nothing here" hint="Come back later." action={<a href="/x">Go</a>} />
      </MemoryRouter>,
    )
    await drawn(container)
    expect(pit(container)).toHaveLength(1)
    expect(pit(container)[0]).toHaveAttribute('data-expression', 'rest')
    expect(screen.getByText('Nothing here')).toHaveClass('text-heading')
    expect(screen.getByText('Come back later.')).toHaveClass('text-muted')
    expect(screen.getByRole('link', { name: 'Go' })).toBeInTheDocument()
  })

  it('makes Pit 120 px inside a card or tab panel and 170 / 200 px on a page', () => {
    const page = render(<EmptyState mascot="wave" title="x" />)
    const pageArt = pit(page.container)[0]
    expect(pageArt).toHaveClass('w-[170px]', 'sm:w-[200px]')
    page.unmount()
    const card = render(<EmptyState mascot="wave" title="x" inCard />)
    expect(pit(card.container)[0]).toHaveAttribute('width', '120')
    expect(card.container.firstElementChild).toHaveClass('p-8')
  })

  it('shows no Pit for an empty state without a mascot', () => {
    const { container } = render(<EmptyState title="Plain" />)
    expect(pit(container)).toHaveLength(0)
    expect(screen.getByText('Plain')).toBeInTheDocument()
  })

  it('says "You\'re offline" in Hebrew too (SPEC §6.13)', async () => {
    await act(() => i18n.changeLanguage('he'))
    try {
      const { container } = render(<OfflineState mascot="offline" onRetry={() => {}} />)
      await drawn(container)
      expect(pit(container)[0]).toHaveAttribute('data-expression', 'offline')
      expect(screen.getByRole('status')).toHaveTextContent(he.states.offline)
      expect(screen.getByText(he.states.offlineHint)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: he.states.retry })).toBeInTheDocument()
    } finally {
      await act(() => i18n.changeLanguage('en'))
    }
  })
})

describe('DataStates as the screen of its own (heading)', () => {
  it('an error is the one h1, with the alert inside it, so the heading role stays', async () => {
    const { container } = render(<ErrorState mascot="error" onRetry={vi.fn()} heading />)
    await drawn(container)
    const h1 = screen.getByRole('heading', { level: 1, name: en.states.loadError })
    expect(h1.querySelector('[role="alert"]')).toHaveTextContent(en.states.loadError)
  })

  it('offline is the one h1 too', async () => {
    const { container } = render(<OfflineState mascot="offline" onRetry={vi.fn()} heading />)
    await drawn(container)
    expect(screen.getByRole('heading', { level: 1, name: en.states.offline })).toBeInTheDocument()
  })
})
