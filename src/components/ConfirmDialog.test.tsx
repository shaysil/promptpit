import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initI18n } from '@/i18n'
import { ConfirmDialog } from './ConfirmDialog'

beforeAll(async () => {
  await initI18n('en')
})

function setup(props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  const onConfirm = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <ConfirmDialog
      open
      title="Delete this post?"
      body="This can't be undone."
      confirmLabel="Delete post"
      tone="danger"
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      {...props}
    />,
  )
  return { onConfirm, onOpenChange }
}

describe('ConfirmDialog', () => {
  it('shows the title, body and labelled buttons in a named dialog', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Delete this post?' })).toBeInTheDocument()
    expect(screen.getByText("This can't be undone.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete post' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('the destructive action uses the destructive variant: --danger text and outline, never filled', () => {
    setup()
    const classes = screen.getByRole('button', { name: 'Delete post' }).className.split(/\s+/)
    expect(classes).toContain('text-danger')
    expect(classes).toContain('border-danger')
    expect(classes.filter((c) => /^bg-/.test(c))).toEqual([])
  })

  it('the dialog is a 16px-radius card (on --surface in dark) with the one allowed shadow', () => {
    setup()
    const cls = screen.getByRole('dialog').className.split(/\s+/)
    expect(cls).toEqual(expect.arrayContaining(['rounded-card', 'bg-panel', 'dark:bg-surface', 'shadow-dialog']))
  })

  it('a default-tone confirm is the primary (violet) button', () => {
    setup({ tone: 'default' })
    const classes = screen.getByRole('button', { name: 'Delete post' }).className.split(/\s+/)
    expect(classes).toContain('bg-brand')
    expect(classes).not.toContain('text-danger')
  })

  it('calls onConfirm once on confirm, then closes', async () => {
    const { onConfirm, onOpenChange } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('does not call onConfirm on cancel', async () => {
    const { onConfirm, onOpenChange } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not call onConfirm when dismissed with Escape', async () => {
    const { onConfirm, onOpenChange } = setup()
    await userEvent.keyboard('{Escape}')
    expect(onConfirm).not.toHaveBeenCalled()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('puts initial focus on Cancel', async () => {
    setup()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('renders nothing when closed', () => {
    setup({ open: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('stays open and ignores a second click while an async confirm is pending', async () => {
    let resolve!: () => void
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    const confirm = screen.getByRole('button', { name: 'Delete post' })
    await userEvent.click(confirm)
    await userEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onOpenChange).not.toHaveBeenCalled()
    resolve()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('stays open and shows an inline error when onConfirm rejects, with buttons enabled again', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('network'))
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.')
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete post' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-busy')
  })

  it('shows the line errorText gives for the error, instead of the general one', async () => {
    const boom = new Error('boom')
    const errorText = vi.fn(() => 'Only the owner can do this.')
    const { onConfirm } = setup({ errorText })
    onConfirm.mockRejectedValue(boom)
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the owner can do this.')
    expect(errorText).toHaveBeenCalledWith(boom)
  })

  it('treats a synchronous throw like a rejection', async () => {
    const onConfirm = vi.fn(() => {
      throw new Error('sync')
    })
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('lets the person retry after a failure and closes on success', async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(undefined)
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onConfirm).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('while pending: aria-busy, buttons aria-disabled but still focused, Escape and Cancel ignored', async () => {
    let resolve!: () => void
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    const confirm = screen.getByRole('button', { name: 'Delete post' })
    await userEvent.click(confirm)
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true')
    expect(confirm).toHaveAttribute('aria-disabled', 'true')
    expect(confirm).not.toBeDisabled()
    expect(confirm).toHaveFocus()
    for (const name of ['Delete post', 'Cancel']) {
      const cls = screen.getByRole('button', { name }).className
      expect(cls).toContain('aria-disabled:pointer-events-none')
      expect(cls).toContain('aria-disabled:opacity-50')
    }
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    resolve()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('a backdrop click dismisses the dialog when nothing is pending (control for the pending case)', async () => {
    const { onOpenChange } = setup()
    const backdrop = document.querySelector('[data-slot=dialog-overlay]') as HTMLElement
    expect(backdrop).not.toBeNull()
    await userEvent.click(backdrop)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('ignores a backdrop click while pending', async () => {
    const onConfirm = vi.fn(() => new Promise<void>(() => {}))
    const onOpenChange = vi.fn()
    setup({ onConfirm, onOpenChange })
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    const backdrop = document.querySelector('[data-slot=dialog-overlay]') as HTMLElement
    expect(backdrop).not.toBeNull()
    await userEvent.click(backdrop)
    // Let any dismissal Base UI schedules after the click run before the negative assertion.
    await new Promise((r) => setTimeout(r, 0))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('clears the failure alert after close and reopen', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('x'))
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button onClick={() => setOpen(true)}>Open it</button>
          <ConfirmDialog
            open={open}
            title="Delete this post?"
            confirmLabel="Delete post"
            onConfirm={onConfirm}
            onOpenChange={setOpen}
          />
        </>
      )
    }
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete post' }))
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Open it' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('returns focus to the trigger when it closes', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Open it</button>
          <ConfirmDialog
            open={open}
            title="Delete this post?"
            confirmLabel="Delete post"
            onConfirm={() => {}}
            onOpenChange={setOpen}
          />
        </>
      )
    }
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Open it' })
    await userEvent.click(trigger)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(trigger).toHaveFocus())
  })
})
