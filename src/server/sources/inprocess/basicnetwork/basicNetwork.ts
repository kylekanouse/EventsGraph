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
    open: (_params, sink) => {
      const feed = new BasicNetworkLiveFeed(sink).start()
      return (): void => { feed.close() }
    },
  }],
})
