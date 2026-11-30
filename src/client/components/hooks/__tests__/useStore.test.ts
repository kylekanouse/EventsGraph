// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React, { act, useState } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { createStore, Store } from '../../../viewmodel/store'
import { HudPaused, useStore } from '../useStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('useStore under a HUD pause', () => {

  let container: HTMLDivElement
  let root: Root
  let renders: number
  let count: Store<number>
  let paused: Store<boolean>

  const Counter = (): React.ReactElement => {
    const value = useStore(count)
    const [draft] = useState(() => `draft-${Math.random()}`)
    renders++
    return React.createElement('span', { 'data-draft': draft }, String(value))
  }

  const shown = (): string => container.querySelector('span')?.textContent ?? ''
  const draft = (): string | null => container.querySelector('span')?.getAttribute('data-draft') ?? null

  beforeEach(async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    renders = 0
    count = createStore(0)
    paused = createStore(false)
    await act(async () => { root.render(React.createElement(HudPaused.Provider, { value: paused }, React.createElement(Counter))) })
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    container.remove()
  })

  it('follows the store while not paused', async () => {
    await act(async () => { count.set(1) })
    await act(async () => { count.set(2) })
    expect(shown()).toBe('2')
    expect(renders).toBe(3)
  })

  it('does not render while paused, then shows the latest value once the pause ends', async () => {
    await act(async () => { paused.set(true) })
    const before = renders
    await act(async () => { count.set(1) })
    await act(async () => { count.set(2) })
    expect(shown()).toBe('0')
    expect(renders).toBe(before)

    await act(async () => { paused.set(false) })
    expect(shown()).toBe('2')
    expect(renders).toBe(before + 1)
  })

  it('keeps components mounted through a pause', async () => {
    const kept = draft()
    await act(async () => { paused.set(true) })
    await act(async () => { count.set(5) })
    await act(async () => { paused.set(false) })
    expect(draft()).toBe(kept)
  })
})
