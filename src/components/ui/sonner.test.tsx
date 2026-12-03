import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ThemeProvider } from '@/design/theme'
import { i18n, initI18n } from '@/i18n'
import he from '@/i18n/he.json'
import { Toaster } from './sonner'

beforeAll(async () => {
  await initI18n('en')
})
afterEach(async () => {
  toast.dismiss()
  await act(() => i18n.changeLanguage('en'))
})

function renderToaster() {
  return render(
    <ThemeProvider>
      <Toaster closeButton />
    </ThemeProvider>,
  )
}

describe('Toaster', () => {
  it('labels the region and the close button through i18n (English)', async () => {
    renderToaster()
    act(() => void toast('Saved'))
    expect(await screen.findByLabelText('Notifications', { exact: true })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Close' })).toBeInTheDocument()
  })

  it('labels them in Hebrew', async () => {
    await act(() => i18n.changeLanguage('he'))
    renderToaster()
    act(() => void toast('נשמר'))
    expect(await screen.findByLabelText(he.toast.region, { exact: true })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: he.common.close })).toBeInTheDocument()
  })
})
