// The Toaster mounts on the first toast, not before (SPEC §10.2), and the toast shows.
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ThemeProvider } from '@/design/theme'
import { initI18n } from '@/i18n'
import { toast } from '@/lib/toast'
import { ToasterHost } from './ToasterHost'

describe('ToasterHost', () => {
  it('renders no Toaster until a toast is asked for, then shows it', async () => {
    await initI18n('en')
    const { container } = render(
      <ThemeProvider>
        <ToasterHost />
      </ThemeProvider>,
    )
    await act(async () => {
      // Let the effects and any load that was going to start do so, then look.
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(container.querySelector('section')).toBeNull()
    toast.success('Saved for the test')
    expect(await screen.findByText('Saved for the test')).toBeInTheDocument()
    toast.dismiss()
  })
})
