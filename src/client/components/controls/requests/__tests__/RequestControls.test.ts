// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { FeaturedEntry, OpenFeedRequest, Manifest } from '../../../../../contract'

const { manifests, featured } = vi.hoisted(() => ({ manifests: { calls: 0, responses: [] as Manifest[][] }, featured: { entries: [] as FeaturedEntry[] } }))

vi.mock('../../../../lib/manifests', () => {
  const next = async (): Promise<Manifest[]> => {
    const response = manifests.responses[Math.min(manifests.calls, manifests.responses.length - 1)]
    manifests.calls++
    return response
  }
  return { fetchManifests: next, startupManifests: next }
})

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

const chosen = (container: HTMLElement): string[] => Array.from(container.querySelectorAll('[role=combobox]')).map((box) => box.textContent || '')

describe('RequestControls showing a request made outside the menu', () => {

  let container: HTMLDivElement
  let root: Root

  const render = async (selected?: OpenFeedRequest): Promise<void> => {
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {}, selected })) })
  }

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
    expect(chosen(container)).toEqual(['Select source ----', 'Select context ----'])

    await render({ oracle: 'mesh', context: 'topology', params: { services: 12 } })
    expect(chosen(container)).toEqual(['Mesh', 'Topology'])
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
    expect(chosen(container).slice(0, 2)).toEqual(['Dummy data', 'Fixed graph'])
  })

  it('reads the manifests again for a context it does not list yet', async () => {
    manifests.responses = [[], [live('late', 'Late source')]]
    await render()
    await render({ oracle: 'late', context: 'topology', params: {} })
    expect(manifests.calls).toBe(2)
    expect(chosen(container)).toEqual(['Late source', 'Topology'])
    expect(fieldValue()).toBe('8')
  })

  it('shows a request it is mounted with, as a link names, from the one start-up read', async () => {
    await render({ oracle: 'mesh', context: 'topology', params: { services: 30 } })
    expect(manifests.calls).toBe(1)
    expect(chosen(container)).toEqual(['Mesh', 'Topology'])
    expect(fieldValue()).toBe('30')
  })

  it('shows no context rather than a wrong one when the request\'s context is not offered', async () => {
    await render()
    await render({ oracle: 'mesh', context: 'topology', params: {} })
    await render({ oracle: 'retired', context: 'gone', params: {} })
    expect(chosen(container)).toEqual(['Select source ----', 'Select context ----'])
    expect(fieldValue()).toBeUndefined()
  })
})

describe('RequestControls choosing a source, then a context', () => {

  let container: HTMLDivElement
  let root: Root

  const maths: Manifest = {
    contractVersion: '8',
    oracle: { id: 'mathematics', label: 'Demo: Mathematics' },
    contexts: [{
      id: 'times-tables', label: 'Times tables on a circle', streamable: true,
      params: { type: 'object', properties: { n: { type: 'integer', minimum: 3, maximum: 500, default: 200 }, m: { type: 'integer', minimum: 2, maximum: 499, default: 3 } } },
    }, {
      id: 'collatz', label: 'Collatz tree', streamable: true,
      params: { type: 'object', properties: { starts: { type: 'integer', minimum: 1, maximum: 1000, default: 100 } } },
    }],
  }

  const openMenu = async (which: 0 | 1): Promise<void> => {
    const box = container.querySelectorAll('[role=combobox]')[which]
    await act(async () => { box?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })) })
  }

  const menu = (): string[] => Array.from(document.querySelectorAll('[role=listbox] > li')).map((li) => li.textContent || '')

  const pick = async (text: string): Promise<void> => {
    const item = Array.from(document.querySelectorAll('[role=option]')).find((li) => li.textContent === text)
    await act(async () => { item?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  }

  const fields = (): string[] => Array.from(container.querySelectorAll('.control-btn-container input[type=number]')).map((input) => (input as HTMLInputElement).value)

  const render = async (): Promise<void> => {
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {} })) })
  }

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

  it('offers the featured group first among the sources and shows it before any choice', async () => {
    featured.entries = [{ oracle: 'mathematics', context: 'times-tables', label: 'Times tables: a cardioid', params: { n: 120, m: 2 } }, { oracle: 'retired', context: 'gone' }]
    await render()
    expect(chosen(container)).toEqual(['Featured', 'Select context ----'])
    await openMenu(0)
    expect(menu()).toEqual(['Select source ----', 'Featured', 'Mesh', 'Demo: Mathematics'])
  })

  it('lists only the featured entries the menu can offer', async () => {
    featured.entries = [{ oracle: 'mathematics', context: 'times-tables', label: 'Times tables: a cardioid', params: { n: 120, m: 2 } }, { oracle: 'retired', context: 'gone' }]
    await render()
    await openMenu(1)
    expect(menu()).toEqual(['Select context ----', 'Times tables: a cardioid'])
  })

  it('chooses a featured entry\'s context and fills its form with the entry\'s params', async () => {
    featured.entries = [{ oracle: 'mathematics', context: 'times-tables', label: 'Times tables: a cardioid', params: { n: 120, m: 2 } }]
    await render()
    await openMenu(1)
    await pick('Times tables: a cardioid')
    expect(chosen(container).slice(0, 2)).toEqual(['Featured', 'Times tables: a cardioid'])
    expect(fields()).toEqual(['120', '2'])
  })

  it('lists only the chosen source\'s contexts, and chooses none until one is picked', async () => {
    await render()
    await openMenu(0)
    await pick('Demo: Mathematics')
    expect(chosen(container)).toEqual(['Demo: Mathematics', 'Select context ----'])
    expect(fields()).toEqual([])
    await openMenu(1)
    expect(menu()).toEqual(['Select context ----', 'Times tables on a circle', 'Collatz tree'])
    await pick('Collatz tree')
    expect(fields()).toEqual(['100'])
  })

  it('chooses the only context of a source that has one', async () => {
    await render()
    await openMenu(0)
    await pick('Mesh')
    expect(chosen(container).slice(0, 2)).toEqual(['Mesh', 'Topology'])
    expect(fields()).toEqual(['8'])
  })

  it('shows no featured group when the server features nothing, as an older server answering 404 does', async () => {
    await render()
    expect(chosen(container)).toEqual(['Select source ----', 'Select context ----'])
    await openMenu(0)
    expect(menu()).toEqual(['Select source ----', 'Mesh', 'Demo: Mathematics'])
  })
})
