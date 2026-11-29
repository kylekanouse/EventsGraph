import { describe, it, expect, vi } from 'vitest'
import Selection from '../../viewmodel/Selection'
import SelectionBridge, { LegacyFocus } from '../SelectionBridge'

// A legacy focus that reports its own changes, as the observer chain does.
const fakeLegacy = () => {
  let focused: string | undefined
  const listeners = new Set<(id: string, focused: boolean) => void>()
  const present = new Set(['a', 'b'])
  const emit = (id: string, on: boolean): void => listeners.forEach((cb) => cb(id, on))
  const legacy: LegacyFocus & { focused: () => string | undefined, click: (id: string) => void, remove: (id: string) => void } = {
    onFocusChange: (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    focus: vi.fn((id: string) => {
      if (focused === id) { return true }
      if (focused) { emit(focused, false) }
      focused = id
      emit(id, true)
      return true
    }),
    blur: vi.fn(() => { if (focused) { const was = focused; focused = undefined; emit(was, false) } }),
    exists: (id) => present.has(id),
    focused: () => focused,
    click: (id) => legacy.focus(id),
    remove: (id) => { present.delete(id); if (focused === id) { focused = undefined; emit(id, false) } },
  }
  return legacy
}

describe('SelectionBridge', () => {

  it('mirrors a legacy click into the selection without focusing twice', () => {
    const selection = new Selection(), legacy = fakeLegacy()
    new SelectionBridge(selection, legacy)
    legacy.click('a')
    expect(selection.state.selected).toEqual({ node: 'a' })
    expect(legacy.focus).toHaveBeenCalledTimes(2)
    expect(legacy.focused()).toBe('a')
  })

  it('focuses the camera when the selection changes elsewhere, and blurs on clear', () => {
    const selection = new Selection(), legacy = fakeLegacy()
    new SelectionBridge(selection, legacy)
    selection.select({ node: 'b' })
    expect(legacy.focused()).toBe('b')
    selection.select({ node: 'a' })
    expect(legacy.focused()).toBe('a')
    expect(selection.state.selected).toEqual({ node: 'a' })
    selection.clear()
    expect(legacy.focused()).toBeUndefined()
  })

  it('keeps the selection of a node that left the scene, so its panel can say so', () => {
    const selection = new Selection(), legacy = fakeLegacy()
    new SelectionBridge(selection, legacy)
    selection.select({ node: 'a' })
    legacy.remove('a')
    expect(selection.state.selected).toEqual({ node: 'a' })
  })

  it('turns hover, link clicks, double-clicks and clicks on empty space into selection changes', () => {
    const selection = new Selection(), legacy = fakeLegacy()
    const bridge = new SelectionBridge(selection, legacy)
    bridge.hover({ kind: 'link', id: 'a→b', ends: { source: 'a', target: 'b' } })
    expect(selection.state.hovered).toEqual({ link: { source: 'a', target: 'b' } })
    bridge.select({ kind: 'link', id: 'a→b', ends: { source: 'a', target: 'b' } }, false)
    expect(selection.state.selected).toEqual({ link: { source: 'a', target: 'b' } })
    expect(legacy.focused()).toBeUndefined()
    bridge.select({ kind: 'node', id: 'b' }, true)
    expect(selection.state).toMatchObject({ selected: { node: 'b' }, details: true })
    expect(legacy.focused()).toBe('b')
    bridge.select(null, false)
    expect(selection.state.selected).toBeUndefined()
  })
})
