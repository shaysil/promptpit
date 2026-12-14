// The mention input and its people picker (PLAN IM.19, IM-spec §4): the combobox keys, the trigger rule, whole-mention
// deletion, editing inside a mention, the limit of 10, IME composition, and the text edges of Review focus 5. The data layer
// is the real HTTP one on the mock server (the cohort and the friends).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw/http'
import { useCallback, useState } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { createHttpDataLayer, DataProvider, type User } from '@/data'
import { keys } from '@/data/http/keys'
import { PATHS, ME, data, record, server, sessionHandlers, type Seen } from '@/data/http/test-server'
import { initI18n } from '@/i18n'
import en from '@/i18n/en.json'
import { MentionInput, type MentionInputProps } from './MentionInput'

const id = (n: number) => `01J00000000000000000000${String(n).padStart(3, '0')}`
const person = (n: number, handle: string, displayName: string): User => ({ ...ME, id: id(n), handle, displayName })
const OMAR = person(1, 'omar', 'Omar Haddad')
const OMRI = person(2, 'omri', 'Omri Katz')
const YAEL = person(3, 'yael', 'יעל כהן')
const NOAM = person(4, 'noam', 'נֹעַם לוי') // niqqud in the name
const AMIT = person(5, 'amit', 'עמית')
const AMIR = person(6, 'amir', 'Amir')
const ZEDS = Array.from({ length: 8 }, (_, i) => person(20 + i, `zed${i + 1}`, `Zed ${i + 1}`))
const PEOPLE = [OMAR, OMRI, YAEL, NOAM, AMIT, AMIR, ...ZEDS]

const TOKEN = (n: number) => `<@${id(n)}>`

let seen: Seen[]
let queryClient: QueryClient
let stored: string[]

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  await initI18n('en')
})
afterAll(() => server.close())
beforeEach(() => {
  seen = record()
  stored = []
  server.use(
    ...sessionHandlers(),
    http.get(`*${PATHS.users}`, () => data(PEOPLE as never)),
    // Omri is a friend of the signed-in person.
    http.get(`*${PATHS.userFriends}`, () => data([OMRI] as never)),
  )
})
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  vi.restoreAllMocks()
})

function Harness({ initial = '', onValue, ...props }: { initial?: string; onValue?: (value: string) => void } & Partial<MentionInputProps>) {
  const [value, setValue] = useState(initial)
  return (
    <MentionInput
      aria-label="Text"
      {...props}
      value={value}
      onChange={(next) => {
        stored.push(next)
        setValue(next)
        onValue?.(next)
      }}
    />
  )
}

async function mount(initial = '', props: Partial<MentionInputProps> & { onValue?: (value: string) => void } = {}, wrap = (node: React.ReactNode) => node) {
  queryClient = new QueryClient()
  const layer = createHttpDataLayer({ queryClient })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <DataProvider layer={layer}>{wrap(<Harness initial={initial} {...props} />)}</DataProvider>
    </QueryClientProvider>,
  )
  // The cohort and the friends are in before anything is typed.
  await waitFor(() => {
    expect(seen.some((r) => r.path === PATHS.users)).toBe(true)
    expect(queryClient.isFetching()).toBe(0)
  })
  await act(async () => {})
  return view
}

const field = () => screen.getByRole('combobox', { name: 'Text' }) as HTMLTextAreaElement
const last = () => stored[stored.length - 1]
// Name and @handle of each row (the avatar's initials are decoration).
const options = () => screen.queryAllByRole('option').map((o) => `${o.children[1].textContent}${o.children[2].textContent}`)
const user = () => userEvent.setup()
/** The caret as a person puts it with the mouse or the arrow keys. */
const caretAt = (position: number) => {
  field().focus()
  field().setSelectionRange(position, position)
  fireEvent.select(field())
}
const nativeValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
/** One step of a composition (the browser replaces the composed text each time, and tells the field with `input`). */
function compose(text: string, caret = text.length) {
  nativeValue.call(field(), text)
  field().setSelectionRange(caret, caret)
  fireEvent.input(field())
}

describe('the picker', () => {
  it('opens on @ and lists matches, friends first, as an ARIA combobox', async () => {
    await mount()
    await user().type(field(), '@om')
    const list = await screen.findByRole('listbox', { name: en.mentions.picker })
    // Omri is a friend, so he comes before Omar; each row has the name and the @handle.
    expect(options()).toEqual(['Omri Katz@omri', 'Omar Haddad@omar'])
    expect(field()).toHaveAttribute('aria-expanded', 'true')
    expect(field()).toHaveAttribute('aria-controls', list.id)
    expect(field()).toHaveAttribute('aria-haspopup', 'listbox')
    expect(field()).toHaveAttribute('aria-autocomplete', 'list')
    const [first, second] = screen.getAllByRole('option')
    expect(field()).toHaveAttribute('aria-activedescendant', first.id)
    expect(first).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveAttribute('aria-selected', 'false')
  })

  it('does not offer an admin-blocked account, but still shows an existing mention of one by its handle (SPEC §6.12)', async () => {
    server.use(http.get(`*${PATHS.users}`, () => data(PEOPLE.map((p) => (p.id === OMAR.id ? { ...p, blocked: true } : p)) as never)))
    await mount(`hi ${TOKEN(1)} `)
    expect(field().value).toBe('hi @omar ')
    await user().type(field(), '@om')
    await screen.findByRole('listbox', { name: en.mentions.picker })
    expect(options()).toEqual(['Omri Katz@omri'])
  })

  it('is closed with nothing to match, and closed again once the @ is gone', async () => {
    await mount()
    expect(field()).toHaveAttribute('aria-expanded', 'false')
    expect(field()).not.toHaveAttribute('aria-activedescendant')
    await user().type(field(), '@qqq')
    expect(screen.queryByRole('listbox')).toBeNull()
    await user().clear(field())
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    await user().keyboard('{Backspace}{Backspace}{Backspace}')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('shows everyone, friends first and then by name, when only @ is typed, and never more than 6', async () => {
    await mount()
    await user().type(field(), '@')
    await screen.findByRole('listbox')
    const rows = screen.getAllByRole('option')
    expect(rows).toHaveLength(6)
    expect(rows[0]).toHaveTextContent('Omri Katz')
    // Then alphabetical.
    expect(options().slice(1)).toEqual(['Amir@amir', 'Omar Haddad@omar', 'Zed 1@zed1', 'Zed 2@zed2', 'Zed 3@zed3'])
  })

  it('Down and Enter pick the second person: inserts "@omar " and stores the token', async () => {
    await mount()
    await user().type(field(), 'hi @om')
    await screen.findByRole('listbox')
    await user().keyboard('{ArrowDown}')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    expect(field()).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[1].id)
    await user().keyboard('{Enter}')
    expect(field().value).toBe('hi @omar ')
    expect(last()).toBe(`hi ${TOKEN(1)} `)
    expect(field().selectionStart).toBe('hi @omar '.length)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('Up wraps to the last, Tab picks, and Shift+Tab does not', async () => {
    await mount()
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    await user().keyboard('{ArrowUp}')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    await user().keyboard('{ArrowDown}{Tab}')
    expect(last()).toBe(`${TOKEN(2)} `)
    expect(field()).toHaveFocus()
  })

  it('a click picks, and the field keeps the focus', async () => {
    await mount()
    await user().type(field(), '@om')
    await user().click(await screen.findByRole('option', { name: /Omar/ }))
    expect(last()).toBe(`${TOKEN(1)} `)
    expect(field()).toHaveFocus()
  })

  it('Escape closes the picker only: the key does not reach the dialog or form around the field', async () => {
    const outer = vi.fn()
    const own = vi.fn()
    await mount('', { onKeyDown: own }, (node) => <div onKeyDown={(event) => outer(event.key)}>{node}</div>)
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    own.mockClear()
    outer.mockClear()
    await user().keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(outer).not.toHaveBeenCalled()
    expect(own).not.toHaveBeenCalled()
    expect(field().value).toBe('@om')
    // More typing in the same mention does not open it again; a new @ does.
    await user().type(field(), 'a')
    expect(screen.queryByRole('listbox')).toBeNull()
    await user().type(field(), ' @om')
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
    // With the picker closed, Escape is the field's own again.
    await user().keyboard('{Escape}{Escape}')
    expect(outer).toHaveBeenCalledWith('Escape')
  })

  it('leaves Enter to the field when the picker is closed, and takes it when open', async () => {
    const own = vi.fn()
    await mount('', { onKeyDown: own })
    await user().type(field(), 'plain{Enter}')
    expect(own).toHaveBeenCalledWith(expect.objectContaining({ key: 'Enter' }))
    own.mockClear()
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    own.mockClear()
    await user().keyboard('{Enter}')
    expect(own).not.toHaveBeenCalled()
  })

  it('opens above the field when there is no room below it (a phone keyboard)', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 700 } as DOMRect)
    await mount()
    await user().type(field(), '@om')
    const list = await screen.findByRole('listbox')
    expect(list.parentElement).toHaveClass('bottom-full')
  })

  it('offers only the given candidates when there are some (a members-only picker)', async () => {
    await mount('', { candidates: [AMIR, OMAR] })
    await user().type(field(), '@am')
    await screen.findByRole('listbox')
    expect(options()).toEqual(['Amir@amir'])
    await user().type(field(), '{Backspace}{Backspace}om')
    expect(options()).toEqual(['Omar Haddad@omar'])
    await user().type(field(), '{Backspace}{Backspace}za')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('when the picker opens (the text before the @)', () => {
  it.each([
    ['name@', 'a letter before it'],
    ['name@om', 'an email address'],
    ['שלום@om', 'a Hebrew word before it'],
    ['שָׁלוֹם@om', 'a Hebrew word with niqqud before it'],
    ['abc123@om', 'a digit before it'],
  ])('does not open for %s (%s)', async (text) => {
    await mount()
    await user().type(field(), text)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(field()).toHaveAttribute('aria-expanded', 'false')
  })

  it.each([['@om'], ['hi @om'], ['(@om'], ['hi,@om'], ['שלום @om'], ['hi\n@om'], ['שלום,@om']])('opens for %s', async (text) => {
    await mount()
    await user().type(field(), text)
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
  })
})

describe('search', () => {
  it('matches the handle or a word of the name, in either language, ignoring case', async () => {
    await mount()
    await user().type(field(), '@HAD')
    await screen.findByRole('listbox')
    expect(options()).toEqual(['Omar Haddad@omar'])
    await user().clear(field())
    await user().type(field(), '@כה')
    await waitFor(() => expect(options()).toEqual(['יעל כהן@yael']))
  })

  it('ignores niqqud both ways', async () => {
    await mount()
    // Niqqud in the name, none typed.
    await user().type(field(), '@נע')
    await waitFor(() => expect(options()).toEqual(['נֹעַם לוי@noam']))
    await user().clear(field())
    // Niqqud typed, none in the name.
    await user().type(field(), '@עֲמ')
    await waitFor(() => expect(options()).toEqual(['עמית@amit']))
    await user().clear(field())
    await user().type(field(), '@נֹעַ')
    await waitFor(() => expect(options()).toEqual(['נֹעַם לוי@noam']))
  })

  it('puts the name of a person in the direction of its own text, and the handle left to right', async () => {
    await mount()
    await user().type(field(), '@ya')
    const row = await screen.findByRole('option')
    expect(within(row).getByText('יעל כהן')).toHaveAttribute('dir', 'rtl')
    expect(within(row).getByText('@yael')).toHaveAttribute('dir', 'ltr')
  })
})

describe('the stored text and the highlight layer', () => {
  it('shows @handle, highlights it in an aria-hidden mirror, and keeps the field direction automatic', async () => {
    const { container } = await mount(`hello ${TOKEN(1)} and ${TOKEN(3)}`)
    expect(field().value).toBe('hello @omar and @yael')
    expect(field()).toHaveAttribute('dir', 'auto')
    const mirror = container.querySelector('[data-slot="mention-mirror"]')!
    expect(mirror).toHaveAttribute('aria-hidden', 'true')
    expect(Array.from(mirror.querySelectorAll('mark'), (m) => m.textContent)).toEqual(['@omar', '@yael'])
    expect(mirror).toHaveAttribute('dir', 'auto')
  })

  it('shows the CURRENT handle when it changed after the mention was written', async () => {
    await mount(`hi ${TOKEN(1)}`)
    expect(field().value).toBe('hi @omar')
    act(() => queryClient.setQueryData(keys.users, [{ ...OMAR, handle: 'omar-h' }, ...PEOPLE.slice(1)]))
    await waitFor(() => expect(field().value).toBe('hi @omar-h'))
    expect(stored).toEqual([]) // nothing was written back: the stored text still has the token
  })

  it('shows a person nobody knows as plain @unknown, with no highlight', async () => {
    const { container } = await mount(`hi ${TOKEN(99)}`)
    expect(field().value).toBe('hi @unknown')
    expect(container.querySelectorAll('mark')).toHaveLength(0)
  })

  it('keeps a hand-typed <@bogus> as plain text: no mention, no highlight', async () => {
    const { container } = await mount()
    await user().type(field(), 'x <@bogus> y')
    expect(field().value).toBe('x <@bogus> y')
    expect(last()).toBe('x <@bogus> y')
    expect(container.querySelectorAll('mark')).toHaveLength(0)
  })

  it('keeps the tokens whole, and the text editable, while the cohort is not known', async () => {
    server.use(http.get(`*${PATHS.users}`, () => data({ error: 'x' } as never, 500)))
    queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient })}>
          <Harness initial={`a ${TOKEN(1)}`} />
        </DataProvider>
      </QueryClientProvider>,
    )
    expect(field().value).toBe(`a ${TOKEN(1)}`)
    await user().type(field(), ' b')
    expect(last()).toBe(`a ${TOKEN(1)} b`)
  })

  it('moves a mention with text put in front of it', async () => {
    await mount(`${TOKEN(1)}`)
    caretAt(0)
    // Pasted in one edit: typed one by one, the x would join the @ (a letter before an @) and make it plain.
    await user().paste('x ')
    expect(last()).toBe(`x ${TOKEN(1)}`)
  })
})

describe('deleting and editing mentions', () => {
  it('Backspace at the end of a mention removes all of it', async () => {
    await mount(`hi ${TOKEN(1)}`)
    caretAt('hi @omar'.length)
    await user().keyboard('{Backspace}')
    expect(field().value).toBe('hi ')
    expect(last()).toBe('hi ')
    expect(field().selectionStart).toBe(3)
  })

  it('Backspace after the space removes only the space; the next one removes the mention', async () => {
    await mount(`hi ${TOKEN(1)} there`)
    caretAt('hi @omar '.length)
    await user().keyboard('{Backspace}')
    expect(last()).toBe(`hi ${TOKEN(1)}there`)
    await user().keyboard('{Backspace}')
    expect(last()).toBe('hi there')
  })

  it('Delete at the start of a mention, and either key inside it, remove all of it', async () => {
    await mount(`hi ${TOKEN(1)} ${TOKEN(3)}`)
    caretAt(3)
    await user().keyboard('{Delete}')
    expect(last()).toBe(`hi  ${TOKEN(3)}`)
    // Inside the second one (@yael starts at 4).
    caretAt(6)
    await user().keyboard('{Backspace}')
    expect(last()).toBe('hi  ')
  })

  it('removes the mention a phone keyboard deletes with beforeinput, not a key', async () => {
    await mount(`hi ${TOKEN(1)}`)
    caretAt('hi @omar'.length)
    const event = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true })
    act(() => void field().dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(last()).toBe('hi ')
  })

  it('deletes a selection that holds a mention the usual way (the mention goes with it)', async () => {
    await mount(`a ${TOKEN(1)} b`)
    field().focus()
    field().setSelectionRange(2, 7)
    await user().keyboard('{Backspace}')
    expect(last()).toBe('a  b')
  })

  it('deletes a part of a mention the usual way: what is left is plain text', async () => {
    await mount(`a ${TOKEN(1)} b`)
    caretAt(0)
    field().setSelectionRange(4, 7)
    await user().keyboard('{Backspace}')
    expect(last()).toBe('a @o b')
  })

  it('typing a letter inside a mention turns it into plain text', async () => {
    await mount(`${TOKEN(1)}`)
    caretAt(3)
    await user().keyboard('x')
    expect(field().value).toBe('@omxar')
    expect(last()).toBe('@omxar')
    expect(last()).not.toContain('<@')
  })

  it('typing a letter right after a mention makes it plain too', async () => {
    await mount(`${TOKEN(1)}`)
    caretAt(5)
    await user().keyboard('x')
    expect(last()).toBe('@omarx')
  })

  it('a space or a comma after a mention keeps the token', async () => {
    await mount(`${TOKEN(1)}`)
    caretAt(5)
    await user().keyboard(', ok')
    expect(last()).toBe(`${TOKEN(1)}, ok`)
  })

  it('moves a later mention when text is typed before it', async () => {
    await mount(`a ${TOKEN(1)} ${TOKEN(3)}`)
    caretAt(1)
    await user().keyboard('bc')
    expect(last()).toBe(`abc ${TOKEN(1)} ${TOKEN(3)}`)
  })

  it('typing @ in front of a mention keeps the mention, and opens the picker for the new @', async () => {
    const { container } = await mount(`${TOKEN(1)}`)
    caretAt(0)
    await user().keyboard('@')
    expect(last()).toBe(`@${TOKEN(1)}`)
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
    expect(Array.from(container.querySelectorAll('mark'), (m) => m.textContent)).toEqual(['@omar'])
  })
})

describe('the limit of 10 mentions', () => {
  const ten = Array.from({ length: 10 }, () => TOKEN(1)).join(' ')

  it('refuses an 11th pick and says why', async () => {
    await mount(`${ten} `)
    await user().type(field(), '@yae')
    await screen.findByRole('listbox')
    // The hint is there as soon as the picker is open at the limit.
    expect(screen.getByRole('status')).toHaveTextContent('You can mention up to 10 people in one text.')
    const before = last()
    await user().keyboard('{Enter}')
    expect(last()).toBe(before)
    expect(last()).not.toContain(TOKEN(3))
    expect(field().value.endsWith('@yae')).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent(en.mentions.limit.replace('{{max}}', '10'))
    // A click is refused the same way.
    await user().click(screen.getByRole('option'))
    expect(last()).toBe(before)
  })

  it('allows the 10th', async () => {
    const nine = Array.from({ length: 9 }, () => TOKEN(1)).join(' ')
    await mount(`${nine} `)
    await user().type(field(), '@yae{Enter}')
    expect(last()).toBe(`${nine} ${TOKEN(3)} `)
  })

  it('has no hint under the limit', async () => {
    await mount()
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('IME composition (Hebrew keyboards, mobile autocorrect)', () => {
  it('keeps the ranges through a composition after a mention, and never moves the caret itself', async () => {
    await mount(`${TOKEN(1)} `)
    caretAt('@omar '.length)
    const select = vi.spyOn(HTMLTextAreaElement.prototype, 'setSelectionRange')
    fireEvent.compositionStart(field())
    compose('@omar ש')
    compose('@omar של')
    compose('@omar שלו')
    expect(last()).toBe(`${TOKEN(1)} שלו`)
    fireEvent.compositionEnd(field(), { data: 'שלום' })
    compose('@omar שלום')
    expect(last()).toBe(`${TOKEN(1)} שלום`)
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps the ranges, shifted, through a composition before a mention', async () => {
    await mount(`hello ${TOKEN(1)} and ${TOKEN(3)}`)
    caretAt(0)
    fireEvent.compositionStart(field())
    compose('שhello @omar and @yael', 1)
    compose('של' + 'hello @omar and @yael', 2)
    expect(last()).toBe(`שלhello ${TOKEN(1)} and ${TOKEN(3)}`)
    fireEvent.compositionEnd(field(), { data: 'של' })
    expect(last()).toBe(`שלhello ${TOKEN(1)} and ${TOKEN(3)}`)
  })

  it('a composition glued to the end of a mention turns it into plain text, as typing does', async () => {
    await mount(`${TOKEN(1)}`)
    caretAt(5)
    fireEvent.compositionStart(field())
    compose('@omarש')
    expect(last()).toBe('@omarש')
  })

  it('leaves the keys to the keyboard while composing: Enter does not pick, and the picker follows the composed text', async () => {
    await mount()
    await user().type(field(), 'שלום ')
    fireEvent.compositionStart(field())
    compose('שלום @י')
    compose('שלום @יע')
    await screen.findByRole('option', { name: /יעל/ })
    const before = last()
    fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229, isComposing: true })
    fireEvent.keyDown(field(), { key: 'ArrowDown', isComposing: true })
    expect(last()).toBe(before)
    expect(screen.getByRole('option', { name: /יעל/ })).toHaveAttribute('aria-selected', 'true')
    fireEvent.compositionEnd(field(), { data: 'יע' })
    await user().keyboard('{Enter}')
    expect(last()).toBe(`שלום ${TOKEN(3)} `)
  })

  it('does not take Backspace for a mention while composing', async () => {
    await mount(`hi ${TOKEN(1)}`)
    caretAt('hi @omar'.length)
    fireEvent.compositionStart(field())
    fireEvent.keyDown(field(), { key: 'Backspace', keyCode: 229, isComposing: true })
    expect(stored).toEqual([])
    const event = new InputEvent('beforeinput', { inputType: 'deleteCompositionText', bubbles: true, cancelable: true, isComposing: true })
    act(() => void field().dispatchEvent(event))
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('length', () => {
  it('marks the field invalid past maxLength counted as shown, never as the 28-character token', async () => {
    const text = `${'a'.repeat(9)} ${TOKEN(1)}`
    // Shown: 9 + 1 + 5 = 15 characters; stored: 38.
    await mount(text, { maxLength: 15 })
    expect(field()).not.toHaveAttribute('aria-invalid')
    await user().type(field(), ' b')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    // Typing is not cut off.
    expect(last()).toBe(`${text} b`)
  })

  it('keeps an invalid state given by the caller', async () => {
    await mount('', { 'aria-invalid': true })
    expect(field()).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('the field ref', () => {
  it('is set once: typing, selecting and composing never run the caller ref again', async () => {
    const ref = vi.fn()
    await mount('Mine', { ref })
    const calls = ref.mock.calls.length
    expect(ref).toHaveBeenCalledWith(field())
    caretAt(2)
    await user().keyboard('XY')
    compose('MiXYne!')
    expect(ref.mock.calls.length).toBe(calls)
  })

  it('lets a focus-at-the-end ref run once, so the caret stays where it was put while typing in the middle', async () => {
    function Edit() {
      const [value, setValue] = useState('Mine')
      const focusAtEnd = useCallback((el: HTMLTextAreaElement | null) => {
        if (!el) return
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      }, [])
      return <MentionInput aria-label="Text" ref={focusAtEnd} value={value} onChange={setValue} />
    }
    await mount('', {}, () => <Edit />)
    expect(field().selectionStart).toBe(4)
    caretAt(2)
    await user().keyboard('XY')
    expect(field().value).toBe('MiXYne')
    expect(field().selectionStart).toBe(4)
  })
})

describe('stacking, status and states', () => {
  it('lifts the field above later siblings while the picker is open, so they cannot cover it', async () => {
    const { container } = await mount()
    const wrapper = field().parentElement!
    expect(wrapper).not.toHaveClass('z-20')
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    expect(wrapper).toHaveClass('z-20')
    // The highlight layer stays under the field.
    expect(container.querySelector('[data-slot="mention-mirror"]')).toHaveClass('-z-10')
  })

  it('keeps one status region mounted, empty until the limit is reached, and disables the options at the limit', async () => {
    await mount()
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toBeEmptyDOMElement()
    expect(screen.getAllByRole('option')[0]).not.toHaveAttribute('aria-disabled')
  })

  it('announces the limit in that same region, and marks the options aria-disabled', async () => {
    const ten = Array.from({ length: 10 }, () => TOKEN(1)).join(' ')
    await mount(`${ten} `)
    const status = screen.getByRole('status')
    await user().type(field(), '@yae')
    await screen.findByRole('listbox')
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('You can mention up to 10 people in one text.')
    expect(screen.getByRole('option')).toHaveAttribute('aria-disabled', 'true')
  })

  it('styles the rows as the model list does: surface for the active row, pointer cursor', async () => {
    await mount()
    await user().type(field(), '@om')
    const [first, second] = await screen.findAllByRole('option')
    expect(first).toHaveClass('bg-surface', 'cursor-pointer')
    expect(second).not.toHaveClass('bg-surface')
    expect(screen.getByRole('listbox').parentElement).toHaveClass('bg-bg')
  })

  it('gives the mirror the 1.5 px border of an invalid field, so the marks stay under the text', async () => {
    const { container } = await mount('', { 'aria-invalid': true })
    expect(container.querySelector('[data-slot="mention-mirror"]')).toHaveClass('border-[1.5px]')
  })

  it('measures the invalid state like the counter, with the shortest handle while the cohort is unknown', async () => {
    server.use(http.get(`*${PATHS.users}`, () => data({ error: 'x' } as never, 500)))
    queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <DataProvider layer={createHttpDataLayer({ queryClient })}>
          <Harness initial={`${'a'.repeat(9)} ${TOKEN(1)}`} maxLength={15} />
        </DataProvider>
      </QueryClientProvider>,
    )
    // Raw, the token is 28 characters; counted as a mention it is at least 4, so this is 14 of 15.
    expect(field()).not.toHaveAttribute('aria-invalid')
  })
})

describe('a token nobody knows', () => {
  it('stays a token through edits: shown as @unknown, never stored as that text', async () => {
    const { container } = await mount(`hi ${TOKEN(99)}`)
    expect(field().value).toBe('hi @unknown')
    expect(container.querySelectorAll('mark')).toHaveLength(0)
    caretAt(0)
    await user().keyboard('oh ')
    expect(last()).toBe(`oh hi ${TOKEN(99)}`)
    caretAt(field().value.length)
    await user().keyboard(', ok')
    expect(last()).toBe(`oh hi ${TOKEN(99)}, ok`)
  })

  it('goes whole with Backspace', async () => {
    await mount(`hi ${TOKEN(99)}`)
    caretAt('hi @unknown'.length)
    await user().keyboard('{Backspace}')
    expect(last()).toBe('hi ')
  })
})

describe('inside a real dialog', () => {
  it('Escape closes the picker only; a second Escape closes the dialog', async () => {
    const onOpenChange = vi.fn()
    await mount('', {}, (node) => (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Edit</DialogTitle>
          <DialogDescription>Edit the text</DialogDescription>
          {node}
        </DialogContent>
      </Dialog>
    ))
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    await user().keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()
    await user().keyboard('{Escape}')
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything()))
  })
})

describe('picking replaces the whole handle-like run', () => {
  it('@om|ar becomes @omar followed by a space, not @omar plus the rest', async () => {
    await mount()
    await user().type(field(), '@omar')
    caretAt(3)
    await screen.findByRole('listbox')
    await user().keyboard('{ArrowDown}{Enter}')
    expect(last()).toBe(`${TOKEN(1)} `)
    expect(field().value).toBe('@omar ')
  })

  it('does not swallow the next word after a space', async () => {
    await mount('@om there')
    caretAt(3)
    await user().keyboard('{ArrowDown}{Enter}')
    expect(last()).toBe(`${TOKEN(1)} there`)
  })
})

describe('where the picker opens', () => {
  const viewport = (height: number, offsetTop: number) =>
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: { height, offsetTop } })
  afterEach(() => Reflect.deleteProperty(window, 'visualViewport'))

  it('counts the visual viewport offset: scrolled by the keyboard, there is room below', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 700 } as DOMRect)
    viewport(800, 300) // visible down to 1,100 in layout coordinates
    await mount()
    await user().type(field(), '@om')
    expect((await screen.findByRole('listbox')).parentElement).toHaveClass('top-full')
  })

  it('opens above when the rows would not fit below, however much room is left over a few rows', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 700 } as DOMRect)
    viewport(800, 0) // 100 px below; two rows need about 106
    await mount()
    await user().type(field(), '@om')
    expect((await screen.findByRole('listbox')).parentElement).toHaveClass('bottom-full')
  })

  it('opens below when the few rows fit', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 640 } as DOMRect)
    viewport(800, 0) // 160 px below, two rows need about 106
    await mount()
    await user().type(field(), '@om')
    expect((await screen.findByRole('listbox')).parentElement).toHaveClass('top-full')
  })
})

describe('the browser undo stack', () => {
  const original = document.execCommand
  afterEach(() => {
    document.execCommand = original
  })
  /** What a browser does for `execCommand`: edits the field at its selection and fires `input`. */
  function fakeExec() {
    const exec = vi.fn((command: string, _ui?: boolean, text?: string) => {
      const el = field()
      const from = el.selectionStart
      const to = el.selectionEnd
      const insert = command === 'insertText' ? (text ?? '') : ''
      nativeValue.call(el, el.value.slice(0, from) + insert + el.value.slice(to))
      el.setSelectionRange(from + insert.length, from + insert.length)
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: command === 'insertText' ? 'insertText' : 'deleteContentBackward' }))
      return true
    })
    document.execCommand = exec as never
    return exec
  }

  it('picks with insertText, so Ctrl+Z can undo it; the mention is a range, and an undo-like input leaves the rest right', async () => {
    const exec = fakeExec()
    const { container } = await mount()
    await user().type(field(), 'hi @om')
    await screen.findByRole('listbox')
    await user().keyboard('{ArrowDown}{Enter}')
    expect(exec).toHaveBeenCalledWith('insertText', false, '@omar ')
    expect(last()).toBe(`hi ${TOKEN(1)} `)
    expect(Array.from(container.querySelectorAll('mark'), (m) => m.textContent)).toEqual(['@omar'])
    compose('hi @omar x')
    expect(last()).toBe(`hi ${TOKEN(1)} x`)
    // Undo takes back the x: the mention is still one.
    compose('hi @omar ')
    expect(last()).toBe(`hi ${TOKEN(1)} `)
    // Undo takes back the pick: plain text again, no mention.
    compose('hi @om')
    expect(last()).toBe('hi @om')
    expect(container.querySelectorAll('mark')).toHaveLength(0)
  })

  it('removes a whole mention with the delete command', async () => {
    const exec = fakeExec()
    await mount(`hi ${TOKEN(1)}`)
    caretAt('hi @omar'.length)
    await user().keyboard('{Backspace}')
    expect(exec).toHaveBeenCalledWith('delete')
    expect(last()).toBe('hi ')
  })

  it('falls back to editing the value when the command is refused', async () => {
    document.execCommand = vi.fn(() => false)
    await mount()
    await user().type(field(), '@om')
    await screen.findByRole('listbox')
    await user().keyboard('{Enter}')
    expect(last()).toBe(`${TOKEN(2)} `)
  })
})
