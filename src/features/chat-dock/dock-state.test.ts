// The dock's window rules (RC-spec §3, PLAN RC.19): three windows, the oldest collapses into a head, the state survives a reload.
import { beforeEach, describe, expect, it } from 'vitest'
import { readUiPrefs } from '@/data/ui-prefs'
import { closeChat, dockStore, headsOf, minimizeChat, openChat, replaceChat, windowsOf, type DockState } from './dock-state'

const EMPTY: DockState = { open: [], minimized: [] }
const opened = (...ids: string[]) => ids.reduce(openChat, EMPTY)

describe('openChat', () => {
  it('opens a window at the end', () => {
    expect(openChat(openChat(EMPTY, 'a'), 'b')).toEqual({ open: ['a', 'b'], minimized: [] })
  })

  it('opens four: three windows and the oldest becomes a head', () => {
    const state = opened('a', 'b', 'c', 'd')
    expect(windowsOf(state)).toEqual(['b', 'c', 'd'])
    expect(headsOf(state)).toEqual(['a'])
  })

  it('opening a window that is open moves it to the newest place and changes nothing else', () => {
    const state = openChat(opened('a', 'b', 'c'), 'a')
    expect(state.open).toEqual(['b', 'c', 'a'])
    expect(windowsOf(state)).toEqual(['b', 'c', 'a'])
    expect(headsOf(state)).toEqual([])
  })

  it('opening a head restores it and collapses the oldest visible window', () => {
    const state = openChat(opened('a', 'b', 'c', 'd'), 'a')
    expect(windowsOf(state)).toEqual(['c', 'd', 'a'])
    expect(headsOf(state)).toEqual(['b'])
  })

  it('does not collapse a window while a head makes room', () => {
    const state = openChat(minimizeChat(opened('a', 'b', 'c'), 'b'), 'd')
    expect(windowsOf(state)).toEqual(['a', 'c', 'd'])
    expect(headsOf(state)).toEqual(['b'])
  })

  it('keeps at most eight chats, dropping the oldest head first', () => {
    const state = opened(...'abcdefghi'.split(''))
    expect(state.open).toHaveLength(8)
    expect(state.open).not.toContain('a')
    expect(windowsOf(state)).toHaveLength(3)
  })
})

describe('minimizeChat, closeChat and replaceChat', () => {
  it('minimize turns a window into a head, in place', () => {
    const state = minimizeChat(opened('a', 'b'), 'a')
    expect(windowsOf(state)).toEqual(['b'])
    expect(headsOf(state)).toEqual(['a'])
  })

  it('close removes the chat from both lists', () => {
    const state = closeChat(minimizeChat(opened('a', 'b', 'c'), 'a'), 'a')
    expect(state).toEqual({ open: ['b', 'c'], minimized: [] })
    expect(closeChat(state, 'nope')).toBe(state)
  })

  it('replace swaps an id where it stands and keeps its state', () => {
    const state = replaceChat(minimizeChat(opened('to:omar', 'b'), 'to:omar'), 'to:omar', 'c9')
    expect(state).toEqual({ open: ['c9', 'b'], minimized: ['c9'] })
  })

  it('replace drops the old id when the new one is already open', () => {
    expect(replaceChat(opened('to:omar', 'c9'), 'to:omar', 'c9')).toEqual({ open: ['c9'], minimized: [] })
  })
})

describe('dockStore (device storage)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps the state in pp.ui, so a reload finds it', () => {
    dockStore.open('a')
    dockStore.open('b')
    dockStore.minimize('a')
    expect(readUiPrefs().dock).toEqual({ open: ['a', 'b'], minimized: ['a'] })
    expect(dockStore.get().dock).toEqual({ open: ['a', 'b'], minimized: ['a'] })
  })

  it('notifies subscribers and returns the same snapshot while nothing changed', () => {
    let calls = 0
    const stop = dockStore.subscribe(() => calls++)
    const first = dockStore.get()
    expect(dockStore.get()).toBe(first)
    dockStore.open('a')
    expect(calls).toBe(1)
    expect(dockStore.get()).not.toBe(first)
    stop()
    dockStore.open('b')
    expect(calls).toBe(1)
  })

  it('asks for the focus of a window or a head', () => {
    dockStore.open('a')
    const first = dockStore.get().focus
    expect(first).toMatchObject({ id: 'a', target: 'window' })
    dockStore.minimize('a', { focusHead: true })
    expect(dockStore.get().focus).toMatchObject({ id: 'a', target: 'head' })
    expect(dockStore.get().focus!.n).toBeGreaterThan(first!.n)
  })

  it('sees storage cleared elsewhere', () => {
    dockStore.open('a')
    localStorage.clear()
    expect(dockStore.get().dock).toEqual({ open: [], minimized: [] })
  })
})
