import { render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeAll, describe, expect, it } from 'vitest'
import { initI18n } from '@/i18n'
import { Wordmark } from './Wordmark'

beforeAll(async () => {
  await initI18n('en')
})

describe('Wordmark', () => {
  it('links home, is named "PromptPit" and shows the decorative Ring P mark first', () => {
    const router = createMemoryRouter([{ path: '/', element: <Wordmark /> }])
    render(<RouterProvider router={router} />)
    const link = screen.getByRole('link', { name: 'PromptPit' })
    expect(link.getAttribute('href')).toBe('/')
    expect(link.getAttribute('dir')).toBe('ltr')
    const mark = link.firstElementChild as Element
    expect(mark.tagName.toLowerCase()).toBe('svg')
    expect(mark.getAttribute('aria-hidden')).toBe('true')
  })
})
