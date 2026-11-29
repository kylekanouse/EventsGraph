import { defineOracle } from '../defineOracle'
import BasicNetworkLiveFeed from './BasicNetworkLiveFeed'
import { liveEncoding } from './liveEncoding'

// A mock service network that changes while it streams.
export const basicNetwork = defineOracle({
  id: 'basicnetwork',
  label: 'Basic network',
  contexts: [{
    id: 'basicnetwork-live',
    label: 'Live',
    streamable: true,
    encoding: liveEncoding,
    fields: {
      node: [
        { key: 'status', label: 'Status', role: 'health', health: { ok: 'ok', degraded: 'warning', down: 'critical' } },
        { key: 'weight', label: 'Weight', type: 'number', role: 'primary' },
      ],
    },
    kinds: {
      node: [{ kind: 'provider', label: 'Provider' }, { kind: 'publisher', label: 'Publisher' }, { kind: 'service', label: 'Service', plural: 'Services' }],
      link: [{ kind: 'calls', label: 'calls', inverseLabel: 'called by' }],
      activity: [{ kind: 'request', label: 'Request' }, { kind: 'error', label: 'Error', outcome: 'error' }],
    },
    actions: [{
      action: { id: 'describe', label: 'Describe', target: 'node', match: { kind: 'service' }, effect: 'read', result: 'details' },
      run: async (target) => {
        const attrs = (target as { attrs?: Record<string, string | number | boolean> } | undefined)?.attrs || {}
        return {
          type: 'details',
          details: {
            sections: [
              { title: 'Now', fields: Object.entries(attrs).map(([label, value]) => ({ label, value })) },
              { title: 'Mock network', fields: [{ label: 'Note', value: 'Generated in process; values change while the feed streams' }] },
            ],
          },
        }
      },
    }],
    open: (_params, sink) => {
      const feed = new BasicNetworkLiveFeed(sink).start()
      return (): void => { feed.close() }
    },
  }],
})
