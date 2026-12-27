// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import type { Viewer } from '../../../app/Viewer'
import FindBox from '../FindBox'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('FindBox and what the mouse acts on', () => {

  let container: HTMLDivElement
  let root: Root
  let mode: InteractionMode
  const select = vi.fn()

  const input = (): HTMLInputElement => container.querySelector('input') as HTMLInputElement
  const key = (target: EventTarget, name: string): Promise<void> => act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })) })
  const type = (text: string): Promise<void> => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })

  beforeEach(async () => {
    mode = 'scene-focus'
    select.mockClear()
    const viewer = {
      hudActive: () => mode === 'hud',
      useHud: () => { mode = 'hud' },
      useScene: () => { mode = 'scene-focus' },
      find: () => [{ id: 'n1', label: 'One' }],
      selection: { select },
    } as unknown as Viewer
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root.render(React.createElement(FindBox, { viewer })) })
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    container.remove()
  })

  it('stays on the panels once a result is chosen, where its details are', async () => {
    await key(document, '/')
    await type('one')
    await key(input(), 'Enter')
    expect(select).toHaveBeenCalledWith({ node: 'n1' })
    expect(mode).toBe('hud')
  })

  it('goes back to the scene when it was opened from there and left without a choice', async () => {
    await key(document, '/')
    expect(mode).toBe('hud')
    await key(input(), 'Escape')
    expect(mode).toBe('scene-focus')
  })

  it('stays on the panels when it was opened from them and left without a choice', async () => {
    mode = 'hud'
    await key(document, '/')
    await key(input(), 'Escape')
    expect(mode).toBe('hud')
  })
})
