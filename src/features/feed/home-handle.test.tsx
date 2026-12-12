// The side columns sit above the page's error boundary: a chunk that cannot load leaves the column empty, not the error
// screen (SPEC §10.2).
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HOME_HANDLE } from './home-handle'

vi.mock('./ProfileSummary', () => {
  throw new Error('Failed to fetch dynamically imported module')
})
vi.mock('./SideColumn', () => ({ SideColumn: () => <p>Side column</p> }))

describe('HOME_HANDLE when a column chunk fails to load', () => {
  it('leaves that column empty and shows the other one', async () => {
    render(
      <>
        <div data-testid="start">{HOME_HANDLE.start}</div>
        <div data-testid="end">{HOME_HANDLE.end}</div>
      </>,
    )
    expect(await screen.findByText('Side column')).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.getByTestId('start')).toBeEmptyDOMElement()
  })
})
