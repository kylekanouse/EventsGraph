// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { FeaturedEntry, OpenFeedRequest, Manifest } from '../../../../../contract'

const { manifests, featured } = vi.hoisted(() => ({ manifests: { calls: 0, responses: [] as Manifest[][] }, featured: { entries: [] as FeaturedEntry[] } }))

vi.mock('../../../../lib/manifests', () => ({
  fetchManifests: async (): Promise<Manifest[]> => {
    const response = manifests.responses[Math.min(manifests.calls, manifests.responses.length - 1)]
    manifests.calls++
    return response
  },
}))

vi.mock('../../../../lib/featured', () => ({ fetchFeatured: async (): Promise<FeaturedEntry[]> => featured.entries }))

const { default: RequestControls } = await import('../RequestControls')

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const live = (id: string, label: string): Manifest => ({
  contractVersion: '2',
  oracle: { id, label },
  contexts: [{
    id: 'topology', label: 'Topology', streamable: true,
    params: { type: 'object', properties: { services: { type: 'integer', minimum: 3, maximum: 40, default: 8 } } },
  }],
})

describe('RequestControls showing a request made outside the menu', () => {

  let container: HTMLDivElement
  let root: Root

  const render = async (selected?: OpenFeedRequest): Promise<void> => {
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {}, selected })) })
  }

  const shown = (): string => container.querySelector('[role=combobox]')?.textContent || ''

  const fieldValue = (): string | undefined => (container.querySelector('.control-btn-container input[type=number]') as HTMLInputElement | null)?.value

  beforeEach(() => {
    manifests.calls = 0
    manifests.responses = [[live('mesh', 'Mesh')]]
    featured.entries = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    container.remove()
  })

  it('selects a generated context and fills its form with the request\'s params', async () => {
    await render()
    expect(shown()).toContain('Select Context')

    await render({ oracle: 'mesh', context: 'topology', params: { services: 12 } })
    expect(shown()).toBe('Mesh: Topology')
    expect(fieldValue()).toBe('12')

    await render({ oracle: 'mesh', context: 'topology', params: { services: 20 } })
    expect(fieldValue()).toBe('20')
  })

  it('selects a context whose form is an enum', async () => {
    manifests.responses = [[live('mesh', 'Mesh'), {
      contractVersion: '2',
      oracle: { id: 'dummydata', label: 'Dummy data' },
      contexts: [{ id: 'dummydata-basic', label: 'Fixed graph', streamable: false, params: { type: 'object', properties: { variant: { type: 'string', enum: ['basic', 'singleNode'], default: 'basic' } } } }],
    }]]
    await render()
    await render({ oracle: 'dummydata', context: 'dummydata-basic', params: { variant: 'singleNode' } })
    expect(shown()).toBe('Dummy data: Fixed graph')
  })

  it('reads the manifests again for a context it does not list yet', async () => {
    manifests.responses = [[], [live('late', 'Late source')]]
    await render()
    await render({ oracle: 'late', context: 'topology', params: {} })
    expect(manifests.calls).toBe(2)
    expect(shown()).toBe('Late source: Topology')
    expect(fieldValue()).toBe('8')
  })

  it('shows no context rather than a wrong one when the request\'s context is not offered', async () => {
    await render()
    await render({ oracle: 'mesh', context: 'topology', params: {} })
    await render({ oracle: 'retired', context: 'gone', params: {} })
    expect(shown()).toContain('Select Context')
    expect(fieldValue()).toBeUndefined()
  })
})

describe('RequestControls featuring contexts', () => {

  let container: HTMLDivElement
  let root: Root

  const maths: Manifest = {
    contractVersion: '8',
    oracle: { id: 'mathematics', label: 'Demo: Mathematics' },
    contexts: [{
      id: 'times-tables', label: 'Times tables on a circle', streamable: true,
      params: { type: 'object', properties: { n: { type: 'integer', minimum: 3, maximum: 500, default: 200 }, m: { type: 'integer', minimum: 2, maximum: 499, default: 3 } } },
    }],
  }

  const shown = (): string => container.querySelector('[role=combobox]')?.textContent || ''

  const openMenu = async (): Promise<void> => {
    await act(async () => { container.querySelector('[role=combobox]')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })) })
  }

  const menu = (): string[] => Array.from(document.querySelectorAll('[role=listbox] > li')).map((li) => li.textContent || '')

  beforeEach(async () => {
    manifests.calls = 0
    manifests.responses = [[live('mesh', 'Mesh'), maths]]
    featured.entries = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => { root.unmount() })
    container.remove()
    document.body.innerHTML = ''
  })

  it('lists the featured contexts first, under their own heading, and leaves out one the menu cannot offer', async () => {
    featured.entries = [{ oracle: 'mathematics', context: 'times-tables', label: 'Times tables: a cardioid', params: { n: 120, m: 2 } }, { oracle: 'retired', context: 'gone' }]
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {} })) })
    await openMenu()
    expect(menu()).toEqual(['Select Context ----', 'Featured', 'Times tables: a cardioid', 'All contexts', 'Mesh: Topology', 'Demo: Mathematics: Times tables on a circle'])
  })

  it('chooses a featured entry\'s context and fills its form with the entry\'s params', async () => {
    featured.entries = [{ oracle: 'mathematics', context: 'times-tables', label: 'Times tables: a cardioid', params: { n: 120, m: 2 } }]
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {} })) })
    await openMenu()
    const entry = Array.from(document.querySelectorAll('[role=option]')).find((li) => li.textContent === 'Times tables: a cardioid')
    await act(async () => { entry?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(shown()).toBe('Demo: Mathematics: Times tables on a circle')
    expect(Array.from(container.querySelectorAll('.control-btn-container input[type=number]')).map((input) => (input as HTMLInputElement).value)).toEqual(['120', '2'])
  })

  it('shows no featured group when the server features nothing, as an older server answering 404 does', async () => {
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {} })) })
    await openMenu()
    expect(menu()).toEqual(['Select Context ----', 'Mesh: Topology', 'Demo: Mathematics: Times tables on a circle'])
  })
})
