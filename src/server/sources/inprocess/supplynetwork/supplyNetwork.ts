import { OracleAdapter } from '../../OracleAdapter'
import { defineOracle } from '../defineOracle'
import { GUARANTEED_HUBS, Places, PlacesData, readPlaces } from './domain/places'
import { RegionKey, Scale } from './domain/model'
import { SPIKE_FACTOR, ScenarioId, Step } from './domain/scenarios'
import { SupplyDeps, SupplyHubs } from './SupplyHub'
import { CONTEXT_ID, CREDITS, DESCRIBE, IMPACT, controls, encoding, fields, kinds, params, views } from './manifest'

const notOpen = (): never => { throw new Error('Open the supply network demo in this feed first.') }

const stepFor = (control: string, values: Record<string, unknown>): Step => {
  switch (control) {
    case 'closeHub': return { at: 0, do: 'closeHub', hub: String(values.hub) }
    case 'reopenHub': return { at: 0, do: 'reopenHub', hub: String(values.hub) }
    case 'failSupplier': return { at: 0, do: 'failSupplier', supplier: 'largestSingleSource', region: values.region as RegionKey }
    case 'demandSpike': return { at: 0, do: 'demandSpike', region: values.region as RegionKey, factor: SPIKE_FACTOR }
    default: return { at: 0, do: 'recoverAll' }
  }
}

/**
 * createSupplyNetwork
 *
 * @description A synthetic global supply network on real geography: suppliers in tiers, plants, ports, DCs and
 *              stores, with goods flowing as activities and storylines in which a port closes, a supplier fails or
 *              demand spikes. Generated in this process from a seed, so it needs no network and repeats exactly.
 */

export const createSupplyNetwork = (deps: Omit<SupplyDeps, 'places'> & { places: () => Promise<Places> }): OracleAdapter => {
  // The places file is read on the first open, so a server or test that never opens the demo does not load it.
  let ready: Promise<SupplyHubs> | undefined
  const hubs = (): Promise<SupplyHubs> => ready ??= deps.places().then((places) => new SupplyHubs({ ...deps, places }))
  return defineOracle({
    id: 'supplynetwork',
    label: 'Demo: Global supply network',
    description: `Synthetic data generated in Events Graph: an invented consumer-goods company, not a real one. ${CREDITS[1]}.`,
    contexts: [{
      id: CONTEXT_ID,
      label: 'Live',
      streamable: true,
      params,
      encoding,
      fields,
      kinds,
      views,
      actions: [
        { action: DESCRIBE, run: async (target, _params, subscriber) => ((await hubs()).forFeed(subscriber) ?? notOpen()).describe(target) },
        { action: IMPACT, run: async (target, _params, subscriber) => ((await hubs()).forFeed(subscriber) ?? notOpen()).impact(target) },
      ],
      controls: controls(GUARANTEED_HUBS).map((control) => ({ control, run: async (values) => (await hubs()).control(stepFor(control.id, values)) })),
      open: async (values, sink, subscriber) => (await hubs()).subscribe({ scale: values.scale as Scale, scenario: values.scenario as ScenarioId, seed: values.seed as number }, sink, subscriber),
    }],
  })
}

export const supplyNetwork = (): OracleAdapter => createSupplyNetwork({
  now: () => Date.now(),
  setInterval: (run, ms) => setInterval(run, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
  places: async () => readPlaces((await import('./data/places.json')).default as unknown as PlacesData),
})
