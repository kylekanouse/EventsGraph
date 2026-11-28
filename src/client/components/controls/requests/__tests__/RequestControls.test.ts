// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { ContextRequest, Manifest } from '../../../../../contract'
import { constants } from '../../../../../server/constants'

const { manifests } = vi.hoisted(() => ({ manifests: { calls: 0, responses: [] as Manifest[][] } }))

vi.mock('../../../../lib/manifests', () => ({
  fetchManifests: async (): Promise<Manifest[]> => {
    const response = manifests.responses[Math.min(manifests.calls, manifests.responses.length - 1)]
    manifests.calls++
    return response
  },
}))

// Vite defines these at build time; the hand-written Twitter forms read them when their modules load.
Object.entries({
  __TWITTER_DEFAULT_FILTERED_STREAM_SAMPLE_SIZE__: 10, __TWITTER_TEST_TWEET_ID__: '1', __TWITTER_TEST_TWEET_IDS__: '1,2',
  __TWITTER_TEST_TWEET_SEARCH_QUERY__: 'q', __TWITTER_TEST_USERNAME_IDS__: 'a,b',
}).forEach(([name, value]) => vi.stubGlobal(name, value))

const { default: RequestControls } = await import('../RequestControls')

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const live = (id: string, label: string): Manifest => ({
  contractVersion: '2',
  oracle: { id, label },
  contexts: [{
    id: 'topology', label: 'Topology', streamable: true, contractVersion: '2',
    params: { type: 'object', properties: { services: { type: 'integer', minimum: 3, maximum: 40, default: 8 } } },
  }],
})

describe('RequestControls showing a request made outside the menu', () => {

  let container: HTMLDivElement
  let root: Root

  const render = async (selected?: ContextRequest): Promise<void> => {
    await act(async () => { root.render(React.createElement(RequestControls, { onControlsUpdate: () => {}, selected })) })
  }

  const shown = (): string => container.querySelector('[role=combobox]')?.textContent || ''

  const fieldValue = (): string | undefined => (container.querySelector('.control-btn-container input[type=number]') as HTMLInputElement | null)?.value

  beforeEach(() => {
    manifests.calls = 0
    manifests.responses = [[live('mesh', 'Mesh')]]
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

    await render({ collection: 'mesh', context: 'topology', isStream: true, params: { services: 12 }, contractVersion: '2' })
    expect(shown()).toBe('Mesh: Topology')
    expect(fieldValue()).toBe('12')

    await render({ collection: 'mesh', context: 'topology', isStream: true, params: { services: 20 }, contractVersion: '2' })
    expect(fieldValue()).toBe('20')
  })

  it('selects a context with a hand-written form', async () => {
    await render()
    await render({ collection: constants.DUMMY_DATA_COLLECTION_ID, context: constants.DUMMY_DATA_BASIC_CONTEXT_ID, isStream: false, params: {} })
    expect(shown()).toBe('Dummy Data Basic')
  })

  it('reads the manifests again for a context it does not list yet', async () => {
    manifests.responses = [[], [live('late', 'Late source')]]
    await render()
    await render({ collection: 'late', context: 'topology', isStream: true, params: {}, contractVersion: '2' })
    expect(manifests.calls).toBe(2)
    expect(shown()).toBe('Late source: Topology')
    expect(fieldValue()).toBe('8')
  })

  it('shows no context rather than a wrong one when the request\'s context is not offered', async () => {
    await render()
    await render({ collection: 'mesh', context: 'topology', isStream: true, params: {}, contractVersion: '2' })
    await render({ collection: 'twitter', context: 'tweet-lookup', isStream: false, params: {} })
    expect(shown()).toContain('Select Context')
    expect(fieldValue()).toBeUndefined()
  })
})
