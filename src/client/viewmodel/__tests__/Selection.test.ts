import { describe, it, expect, vi } from 'vitest'
import Selection, { mergedInto } from '../Selection'
import { createStore, createThrottle } from '../store'

const a = { node: 'a' }, b = { node: 'b' }, ab = { link: { source: 'a', target: 'b' } }

describe('store', () => {

  it('notifies on change only, and stops after unsubscribing', () => {
    const store = createStore(1)
    const seen: number[] = []
    const off = store.subscribe((value) => seen.push(value))
    store.set(1)
    store.set(2)
    store.update((v) => v + 1)
    off()
    store.set(9)
    expect(seen).toEqual([2, 3])
    expect(store.get()).toBe(9)
  })

  it('throttles publishing to once per interval', () => {
    vi.useFakeTimers()
    const publish = vi.fn()
    const throttle = createThrottle(publish, 250)
    throttle.mark(); throttle.mark(); throttle.mark()
    expect(publish).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(publish).toHaveBeenCalledTimes(1)
    throttle.mark()
    throttle.flush()
    vi.advanceTimersByTime(500)
    expect(publish).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})

describe('Selection', () => {

  it('selects, ignores a repeat, and keeps history of earlier selections', () => {
    const selection = new Selection()
    const listener = vi.fn()
    selection.subscribe(listener)

    selection.select(a)
    selection.select({ node: 'a' })
    selection.select(ab)
    expect(listener).toHaveBeenCalledTimes(2)
    expect(selection.state.selected).toEqual(ab)
    expect(selection.state.previous).toEqual([a])

    selection.clear()
    expect(selection.state.selected).toBeUndefined()
    expect(selection.state.previous).toEqual([a, ab])
  })

  it('opens details only for a selection, and closes them when another entity is selected', () => {
    const selection = new Selection()
    selection.openDetails()
    expect(selection.state.details).toBe(false)
    selection.select(a, { details: true })
    expect(selection.state.details).toBe(true)
    selection.select(b)
    expect(selection.state.details).toBe(false)
  })

  it('steps through an order, wrapping, and keeps the details view open', () => {
    const selection = new Selection()
    const order = [a, b, { node: 'c' }]
    selection.step(order, -1)
    expect(selection.state.selected).toEqual({ node: 'c' })
    selection.openDetails()
    selection.step(order, 1)
    expect(selection.state.selected).toEqual(a)
    expect(selection.state.details).toBe(true)
  })

  it('follows a merged node to the node that absorbed it, keeping the details view', () => {
    const selection = new Selection()
    selection.select({ node: 'Quake:usgs:1' }, { details: true })
    const into = mergedInto([
      { type: 'merged', from: 'Quake:usgs:1', into: 'Quake:emsc:7' },
      { type: 'merged', from: 'Quake:emsc:7', into: 'Quake:emsc:9' },
      { type: 'split', from: 'Quake:emsc:9', into: 'Quake:usgs:3' },
    ])
    expect([...into]).toEqual([['Quake:usgs:1', 'Quake:emsc:9'], ['Quake:emsc:7', 'Quake:emsc:9']])
    selection.follow(into)
    expect(selection.state).toMatchObject({ selected: { node: 'Quake:emsc:9' }, details: true })
    selection.follow(new Map([['elsewhere', 'x']]))
    expect(selection.state.selected).toEqual({ node: 'Quake:emsc:9' })
  })

  it('forgets removed refs in hover and history but keeps the selection', () => {
    const selection = new Selection()
    selection.select(a)
    selection.select(b)
    selection.hover(a)
    selection.forget((ref) => 'node' in ref && ref.node !== 'a' && ref.node !== 'b')
    expect(selection.state.hovered).toBeUndefined()
    expect(selection.state.previous).toEqual([])
    expect(selection.state.selected).toEqual(b)
  })
})
