import { ActionResult, EncodingProfile, ManifestContext, Node } from '../../../../contract'
import { OracleAdapter, Subscriber, subscriberKey } from '../../OracleAdapter'
import { defineOracle } from '../defineOracle'
import { httpQuakeApis } from './apis'
import QuakeHub from './QuakeHub'
import { FEED, LOCATOR, QUAKE, REGION } from './projection'
import { AGENCIES, Agency } from './records'
import { QUAKE_VIEWS } from './views'

const SOUND = './assets/audio/explosion.ogg'

const encoding: EncodingProfile = {
  nodes: [
    {
      match: { kind: QUAKE },
      size: { from: 'attrs.magnitude', domain: [2.5, 8], range: [2.5, 14] },
      color: { from: 'attrs.lens', map: { both: '#e3b341', usgs: '#58a6ff', emsc: '#bc8cff' }, default: '#8b949e', labels: { both: 'Both agencies', usgs: 'USGS only', emsc: 'EMSC only' } },
      emphasis: { from: 'attrs.magnitude', domain: [3, 7], range: [0.25, 4] },
    },
    { match: { kind: REGION }, color: '#6e7681', size: 3, charge: -15, emphasis: { from: 'attrs.quakes', domain: [1, 10], range: [0.5, 2.5] } },
    { match: { kind: LOCATOR }, color: '#3fb950', size: 4, charge: -40 },
    { match: { kind: FEED }, color: '#f0f6fc', size: 8, charge: -200 },
  ],
  links: [
    { match: { kind: 'inRegion' }, color: '#30363d', distance: 6 },
    { match: { kind: 'locatedBy' }, color: '#1f3a5f', distance: 40 },
  ],
  activities: [
    { match: { kind: 'QuakeDetected' }, pulse: { color: '#ff7b72', scale: 3, decayMs: 3000 }, sound: { url: SOUND, volume: { from: 'magnitude', domain: [0, 1], range: [0.15, 0.6] } } },
    { match: { kind: 'QuakeRevised' }, pulse: { color: '#d29922', scale: 1.6, decayMs: 1500 } },
    { match: { kind: 'QuakeMerged' }, pulse: { color: '#e3b341', scale: 2.4, decayMs: 2500 } },
    { match: { kind: 'QuakeFound' }, pulse: { color: '#a5d6ff', scale: 1.5, decayMs: 2000 } },
    { match: { kind: 'NearbyRequested' }, pulse: { color: '#58a6ff', scale: 2.5, decayMs: 1500 } },
    { match: { kind: 'NearbyCompleted' }, pulse: { color: '#3fb950', scale: 3, decayMs: 2500 } },
    { match: { kind: 'NearbyPartial' }, pulse: { color: '#d29922', scale: 3, decayMs: 2500 } },
    { match: { kind: 'FeedFailed' }, pulse: { color: '#f85149', scale: 2, decayMs: 2000 } },
  ],
}

const fields: ManifestContext['fields'] = {
  node: [
    { key: 'health', label: 'Health', role: 'health' },
    { key: 'magnitude', label: 'Magnitude', type: 'number', role: 'primary' },
    { key: 'depthKm', label: 'Depth', type: 'number', unit: 'km', role: 'secondary' },
    { key: 'time', label: 'Origin time', type: 'time', format: 'time', role: 'secondary' },
    { key: 'sources', label: 'Reported by', role: 'secondary' },
    { key: 'match', label: 'Matched by', role: 'detail' },
    { key: 'conflict', label: 'Agencies disagree', role: 'detail' },
    { key: 'region', label: 'Seismic region (EMSC)', role: 'detail' },
    { key: 'nearestPlace', label: 'Nearest place (USGS)', role: 'detail' },
    { key: 'impact', label: 'PAGER alert (USGS)', role: 'detail' },
    { key: 'tsunami', label: 'Tsunami flag (USGS)', type: 'boolean', role: 'detail' },
    { key: 'significance', label: 'Significance (USGS)', type: 'number', role: 'detail' },
    { key: 'usgsMagnitude', label: 'Magnitude, USGS', type: 'number', role: 'detail' },
    { key: 'emscMagnitude', label: 'Magnitude, EMSC', type: 'number', role: 'detail' },
    { key: 'magnitudeType', label: 'Magnitude type', role: 'detail' },
    { key: 'locatedBy', label: 'Located by', role: 'detail' },
    { key: 'usgsId', label: 'USGS event id', role: 'identifier' },
    { key: 'emscId', label: 'EMSC event id', role: 'identifier' },
    { key: 'quakes', label: 'Quakes', type: 'number', role: 'primary' },
    { key: 'status', label: 'Feed status', role: 'secondary' },
    { key: 'records', label: 'Reports', type: 'number', role: 'detail' },
    { key: 'lastPollAt', label: 'Last poll', type: 'time', format: 'time', role: 'detail' },
    { key: 'lastError', label: 'Last error', role: 'detail' },
    { key: 'lat', type: 'number', role: 'hidden' },
    { key: 'lon', type: 'number', role: 'hidden' },
    { key: 'lens', role: 'hidden' },
    { key: 'inUsgs', type: 'boolean', role: 'hidden' },
    { key: 'inEmsc', type: 'boolean', role: 'hidden' },
    { key: 'connected', type: 'boolean', role: 'hidden' },
    { key: 'overlay', type: 'boolean', role: 'hidden' },
  ],
}

const kinds: ManifestContext['kinds'] = {
  node: [
    { kind: QUAKE, label: 'Earthquake', plural: 'Earthquakes' },
    { kind: REGION, label: 'Seismic region', plural: 'Seismic regions' },
    { kind: LOCATOR, label: 'Locating centre', plural: 'Locating centres', hidden: true },
    { kind: FEED, label: 'Agency feed', plural: 'Agency feeds', hidden: true },
  ],
  link: [
    { kind: 'inRegion', label: 'in', inverseLabel: 'contains' },
    { kind: 'locatedBy', label: 'located by', inverseLabel: 'located' },
  ],
  activity: [
    { kind: 'QuakeDetected', label: 'New quake' },
    { kind: 'QuakeRevised', label: 'Revised' },
    { kind: 'QuakeMerged', label: 'Matched across agencies' },
    { kind: 'QuakeFound', label: 'Found by Nearby' },
    { kind: 'NearbyRequested', label: 'Nearby asked' },
    { kind: 'NearbyCompleted', label: 'Nearby answered' },
    { kind: 'NearbyPartial', label: 'Nearby partly answered', outcome: 'warning' },
    { kind: 'FeedFailed', label: 'Feed failed', outcome: 'error' },
  ],
}

const idOf = (target: unknown): string => {
  const id = (target as Node | undefined)?.id
  if (!id) { throw new Error('this action runs on a node') }
  return id
}

const message = (text: string): ActionResult => ({ type: 'message', text })

const keyOf = (subscriber: Subscriber | undefined): string | undefined => subscriber && subscriberKey(subscriber)

const AGENCY_PARAMS = { type: 'object' as const, properties: { agency: { type: 'string' as const, title: 'Agency', enum: AGENCIES } }, required: ['agency'] }

/**
 * createQuakesOracle
 *
 * @description Live earthquakes from two agencies, USGS and EMSC, merged into one world: one context, every open
 *              feed sharing one hub. Nearby's answers go to the asking viewer only; connecting and disconnecting an
 *              agency are operator controls.
 */

export const createQuakesOracle = (hub: QuakeHub): OracleAdapter => defineOracle({
  id: 'quakes',
  label: 'Earthquakes: USGS + EMSC',
  description: 'Magnitude 2.5 and above in the last day, from the USGS and the EMSC, matched into one quake per event. '
    + 'Data: USGS (U.S. public domain) and EMSC-CSEM SeismicPortal, https://www.seismicportal.eu (CC BY 4.0).',
  contexts: [{
    id: 'live',
    label: 'Live, both agencies merged',
    streamable: true,
    encoding,
    fields,
    kinds,
    views: QUAKE_VIEWS,
    actions: [
      {
        action: { id: 'describe', label: 'Details', target: 'node', effect: 'read', result: 'details' },
        run: async (target, _params, subscriber) => ({ type: 'details', details: hub.describe(idOf(target), keyOf(subscriber)) }),
      },
      {
        action: {
          id: 'nearby', label: 'Quakes nearby, both agencies', target: 'node', match: { kind: QUAKE }, effect: 'read', result: 'message',
          description: 'Asks USGS and EMSC for magnitude 2.5 and above within the radius over the last 30 days, and merges the answers into your scene only',
          params: { type: 'object', properties: { radiusKm: { type: 'number', title: 'Radius (km)', default: 300, minimum: 10, maximum: 1000 } } },
        },
        run: async (target, params, subscriber) => message(await hub.nearby(idOf(target), Number(params.radiusKm), keyOf(subscriber))),
      },
      { action: { id: 'openUsgs', label: 'Open at USGS', target: 'node', match: { kind: QUAKE, 'attrs.inUsgs': true }, effect: 'navigate', url: 'https://earthquake.usgs.gov/earthquakes/eventpage/{attrs.usgsId}' } },
      { action: { id: 'openEmsc', label: 'Open at EMSC', target: 'node', match: { kind: QUAKE, 'attrs.inEmsc': true }, effect: 'navigate', url: 'https://www.seismicportal.eu/eventdetails.html?unid={attrs.emscId}' } },
    ],
    controls: [
      {
        control: { id: 'disconnect', label: 'Disconnect an agency', description: 'Retracts everything the agency contributed, for every viewer of this context. Changes what Events Graph shows, not the agency', params: AGENCY_PARAMS },
        run: async (params) => hub.setConnected(params.agency as Agency, false),
      },
      {
        control: { id: 'reconnect', label: 'Reconnect an agency', params: AGENCY_PARAMS },
        run: async (params) => hub.setConnected(params.agency as Agency, true),
      },
    ],
    open: (_params, sink, subscriber) => hub.subscribe(sink, keyOf(subscriber)),
  }],
})

export const quakes: OracleAdapter = createQuakesOracle(new QuakeHub({ apis: httpQuakeApis() }))
