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
    fields: { node: ['status', 'weight'] },
    open: (_params, sink) => {
      const feed = new BasicNetworkLiveFeed(sink).start()
      return (): void => { feed.close() }
    },
  }],
})
