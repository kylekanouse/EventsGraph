import { describe, it, expect } from 'vitest'
import { Message, Node, Ontology, OntologySchema, entityType } from '../contract'
import { effectiveOntology, withProposals } from '../compose/ontology'
import { buildRegistry } from '../server/sources'
import { parseBindings } from '../client/world/bindings'
import Semantics from '../client/viewmodel/Semantics'
import { earnedViews } from '../client/app/space/earned'
import { place } from '../client/app/space/systems'
import { legendFromGrammar } from '../client/viewmodel/legend'
import { meaningEncoding } from '../client/encoding/meaningEncoding'
import Composer from '../client/world/Composer'
import { DEFAULT_THEME } from '../client/theme'
import { identityRole } from '../client/viewmodel/expression/roles'

// The acceptance scenario: open the earthquake world, add the supply network and a file of your own sites with
// latitudes and longitudes (with bindings that say which fields those are). With no view and no profile written by
// anyone, all three stand on one globe under one legend; health, size and "who reports this" read the same way on
// each.

// A viewer's own file: its bindings, and the type they produce with what each field means. Its fields are named
// unlike either built-in source's.
const SITES = JSON.stringify({
  translation: { entities: [{ type: 'Office', from: 'offices[*]', key: 'code', properties: { latitude: 'pos.lat', longitude: 'pos.lng' } }] },
  ontology: { version: '0.0.1', entities: [{ type: 'Office', key: ['code'], properties: [
    { key: 'latitude', role: 'position', coordinate: 'latitude' },
    { key: 'longitude', role: 'position', coordinate: 'longitude' },
  ] }] },
})

const ontologyOfAllThree = (): Ontology => {
  const registry = buildRegistry()
  const served = registry.ontology()
  const { ontology } = parseBindings(SITES)
  return withProposals(served, ontology ? [ontology] : []) as Ontology
}

describe('acceptance scenario: three sources, one language', () => {

  it('offers a map and a globe for the three, though nobody wrote a view for the combination', () => {
    const semantics = new Semantics(undefined, ontologyOfAllThree())
    const shown: Node[] = [
      { id: 'q1', kind: 'Quake', attrs: { lat: 35.7, lon: 139.7, magnitude: 5.2 } },
      { id: 'q2', kind: 'Quake', attrs: { lat: -33.4, lon: -70.6, magnitude: 6.1 } },
      { id: 'p1', kind: 'Plant', attrs: { lat: 48.1, lon: 11.6, throughput: 900 } },
      { id: 'd1', kind: 'DC', attrs: { lat: 51.5, lon: -0.1, revenuePerDay: 2e5 } },
      { id: 'o1', kind: 'Office', attrs: { latitude: 40.4, longitude: -3.7 } },
      { id: 'o2', kind: 'Office', attrs: { latitude: 59.3, longitude: 18.1 } },
    ]
    const coordinates = shown.map((node) => semantics.coordinatesOf(node))
    const views = earnedViews(coordinates)
    expect(views.map((view) => view.id)).toEqual(['network', 'map', 'globe'])
    const globe = views.find((view) => view.id === 'globe')!
    expect(shown.filter((node, i) => place(globe.space, node.attrs, coordinates[i]) === undefined)).toEqual([])
  })

  it('takes a viewer\'s proposed types beneath what the deployment declares, never over it', () => {
    const declared = effectiveOntology([], OntologySchema.parse({ version: '1.0.0', entities: [{ type: 'Office', key: ['code'], label: 'Branch office' }] }))
    const merged = withProposals(declared, [OntologySchema.parse({ version: '0.0.1', entities: [{ type: 'Office', key: ['code'], label: 'My office', properties: [{ key: 'latitude', role: 'position', coordinate: 'latitude' }] }] })])
    expect(merged?.entities?.[0]).toMatchObject({ label: 'Branch office', properties: [{ key: 'latitude', coordinate: 'latitude' }] })
  })

  const shown: Node[] = [
    { id: 'q1', kind: 'Quake', attrs: { lat: 35.7, lon: 139.7, magnitude: 5.2 }, provenance: { sources: ['usgs', 'emsc'] } },
    { id: 'q2', kind: 'Quake', attrs: { lat: -33.4, lon: -70.6, magnitude: 6.1 }, provenance: { sources: ['usgs'], partial: true } },
    { id: 'p1', kind: 'Plant', attrs: { lat: 48.1, lon: 11.6, throughput: 900, status: 'disrupted' } },
    { id: 'd1', kind: 'DC', attrs: { lat: 51.5, lon: -0.1, revenuePerDay: 2e5, status: 'ok' } },
    { id: 'o1', kind: 'Office', attrs: { latitude: 40.4, longitude: -3.7 } },
  ]

  it('explains all three with one legend generated from the grammar, with no row from any source\'s profile', () => {
    const registry = buildRegistry()
    const contexts = registry.listManifests().flatMap((m) => m.contexts.filter((c) => ['live', 'supply-live'].includes(c.id) && ['quakes', 'supplynetwork'].includes(m.oracle.id)))
    expect(contexts.map((c) => 'encoding' in c)).toEqual([false, false])
    const legend = legendFromGrammar(new Semantics(undefined, ontologyOfAllThree()), shown, undefined, { warning: true, error: true })
    expect(legend.map((section) => section.title)).toEqual(['Kinds', 'Reported by', 'Size', 'Activity'])
    expect(legend[0].rows.every((row) => typeof row.swatch === 'object' && row.swatch !== null && 'role' in row.swatch)).toBe(true)
    expect(legend[1].rows.map((row) => row.label)).toEqual(['USGS'])
  })

  it('reads health the same way on each: the same ring for the same health, whichever source reports it', () => {
    const registry = buildRegistry()
    const semantics = (oracle: string, context: string): Semantics => new Semantics(registry.listManifests().find((m) => m.oracle.id === oracle)?.contexts.find((c) => c.id === context), registry.ontology())
    const supply = meaningEncoding(semantics('supplynetwork', 'supply-live')).node({ id: 'p1', kind: 'Plant', attrs: { status: 'disrupted' } })
    const network = meaningEncoding(semantics('basicnetwork', 'basicnetwork-live')).node({ id: 's1', kind: 'service', attrs: { status: 'down' } })
    expect(supply.outline).toEqual(network.outline)
    expect(supply.outline?.style).toBe('double')
  })

  it('reads size the same way on each: from each type\'s declared magnitude, named in the legend', () => {
    const semantics = new Semantics(undefined, ontologyOfAllThree())
    expect(shown.map((node) => semantics.magnitudeOf(node) !== undefined)).toEqual([true, true, true, true, false])
    const sizes = legendFromGrammar(semantics, shown).find((section) => section.title === 'Size')?.rows.map((row) => `${row.label} · ${row.detail}`)
    expect(sizes).toEqual(['by Magnitude · Earthquakes', 'by Revenue per day · Distribution centres', 'by Throughput, pallets/day · Plants'])
  })

  it('reads "who reports this" the same way on each: one provenance shape, the browser as one more source', () => {
    const out: Message[] = []
    const composer = new Composer((message) => out.push(message))
    const at = (seq: number, graph: { nodes: Node[] }): Message => ({ contractVersion: '9', feed: 'quakes-live', seq, type: 'snapshot', graph: { ...graph, links: [] } })
    composer.server(at(1, { nodes: [
      { id: 'Quake:q1', kind: 'Quake', attrs: { lat: 35.7, lon: 139.7, magnitude: 5.2 }, provenance: { sources: ['usgs', 'emsc'] } },
      { id: 'Quake:q2', kind: 'Quake', attrs: { lat: -33.4, lon: -70.6, magnitude: 6.1 }, provenance: { sources: ['usgs'], partial: true } },
    ] }))
    composer.extra('supply-live', 'Supply network', at(1, { nodes: [
      { id: 'p1', kind: 'Plant', attrs: { lat: 48.1, lon: 11.6, throughput: 900 } },
      { id: 'p2', kind: 'Plant', attrs: { lat: 45.5, lon: 9.2, throughput: 400 } },
    ] }))
    composer.addLocal({ id: 'sites', label: 'My sites', format: 'translation', translation: { entities: [
      { type: 'Office', from: 'offices[*]', key: 'code', properties: { latitude: 'pos.lat', longitude: 'pos.lng' } },
      { type: 'Plant', from: 'plants[*]', key: 'id' },
    ] } })
    composer.local('sites', { offices: [{ code: 'MAD', pos: { lat: 40.4, lng: -3.7 } }], plants: [{ id: 'p1' }] })
    const last = [...out].reverse().find((message) => message.type === 'snapshot')
    const nodes = new Map((last?.type === 'snapshot' ? last.graph.nodes : []).map((node) => [node.id, node]))
    out.filter((message) => message.type === 'delta').forEach((message) => { if (message.type === 'delta') { message.delta.upsertNodes?.forEach((node) => nodes.set(node.id, node)) } })

    const semantics = new Semantics(undefined, ontologyOfAllThree(), 'quakes')
    const reported = (id: string) => { const { sources, partial } = semantics.provenanceOf(nodes.get(id) as Node); return { sources, partial } }
    expect(reported('Quake:q1')).toEqual({ sources: ['usgs', 'emsc'], partial: false })
    expect(reported('Quake:q2')).toEqual({ sources: ['usgs'], partial: true })
    expect(reported('browser:Plant:p1')).toEqual({ sources: ['Supply network', 'My sites'], partial: false })
    expect(reported('browser:Plant:p2')).toEqual({ sources: ['Supply network'], partial: true })
    expect(reported('browser:Office:MAD')).toEqual({ sources: ['My sites'], partial: false })

    const encode = meaningEncoding(semantics)
    const mark = (source: string) => DEFAULT_THEME.linear(identityRole(semantics.sourceSlot(source)))
    expect(semantics.sourceSlot('usgs')).not.toBe(entityType(semantics.ontology, 'Quake')?.identity)
    expect(encode.node(nodes.get('Quake:q2') as Node).band).toEqual([mark('usgs'), undefined, undefined, undefined])
    expect(encode.node(nodes.get('browser:Plant:p2') as Node).band).toEqual([mark('Supply network'), undefined, undefined, undefined])
    expect(['Quake:q1', 'browser:Plant:p1', 'browser:Office:MAD'].map((id) => encode.node(nodes.get(id) as Node).band)).toEqual([undefined, undefined, undefined])
  })
})
