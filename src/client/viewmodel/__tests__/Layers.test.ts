import { describe, expect, it } from 'vitest'
import Layers, { LayerSetup, creditsOf, typeLayer, relationLayer } from '../Layers'

const quake = (lens: string, magnitude: number, overlay?: boolean) => ({ kind: 'quake', attrs: { lens, magnitude, ...(overlay ? { overlay } : {}) } })

const NODES: Array<{ kind: string, attrs: Record<string, unknown> }> = [
  quake('both', 6.1), quake('emsc', 3.0), quake('emsc', 4.4), quake('usgs', 2.6), quake('emsc', 5.0, true),
  { kind: 'region', attrs: {} }, { kind: 'locator', attrs: {} },
]

const SETUP: LayerSetup = {
  nodeKinds: [{ kind: 'quake', label: 'Earthquakes' }, { kind: 'region', label: 'Seismic regions' }, { kind: 'locator', label: 'Locating centres', hidden: true }],
  linkKinds: [{ kind: 'inRegion', label: 'in' }],
  layers: [
    { id: typeLayer('quake'), label: 'Earthquakes', select: { type: 'quake' }, filter: { property: 'magnitude', label: 'Magnitude at least', domain: [2.5, 8], step: 0.5 } },
    { id: 'both', label: 'both agencies', parent: typeLayer('quake'), select: { type: 'quake', where: { lens: 'both' } }, attribution: ['USGS', 'EMSC'] },
    { id: 'emsc', label: 'EMSC only', parent: typeLayer('quake'), select: { type: 'quake', where: { lens: 'emsc' } }, attribution: ['EMSC'] },
    { id: 'usgs', label: 'USGS only', parent: typeLayer('quake'), select: { type: 'quake', where: { lens: 'usgs' } }, attribution: ['USGS'] },
    { id: 'drops', label: 'Drop lines', band: 'derived', derive: 'dropLine', select: { type: 'quake' }, opacity: 0.5 },
  ],
  foundation: [{ id: 'coast', label: 'Coastlines', credit: 'Natural Earth' }, { id: 'ocean', label: 'Ocean', visible: false, credit: 'Ocean data' }],
}

const configured = (): Layers => {
  const layers = new Layers()
  layers.configure(SETUP)
  return layers
}

const shown = (layers: Layers) => NODES.filter((node) => layers.visibleNode(node))

const rows = (layers: Layers) => layers.rows({ nodes: NODES, links: [{ kind: 'inRegion' }, { kind: 'inRegion' }], kindLabel: (kind) => kind })

describe('Layers', () => {

  it('starts with declared hidden kinds hidden, and lists the bands with counts', () => {
    const layers = configured()
    expect(shown(layers)).toHaveLength(6)
    expect(rows(layers).map((row) => [row.id, row.band, row.depth, row.count, row.visible])).toEqual([
      ['type:quake', 'data', 0, 5, true],
      ['both', 'data', 1, 1, true],
      ['emsc', 'data', 1, 3, true],
      ['usgs', 'data', 1, 1, true],
      ['type:region', 'data', 0, 1, true],
      ['type:locator', 'data', 0, 1, false],
      ['relation:inRegion', 'data', 0, 2, true],
      ['overlay', 'data', 0, 1, true],
      ['drops', 'derived', 0, undefined, true],
      ['coast', 'foundation', 0, undefined, true],
      ['ocean', 'foundation', 0, undefined, false],
    ])
  })

  it('soloing "EMSC only" shows exactly the EMSC-only quakes, and soloing it again ends the solo', () => {
    const layers = configured()
    layers.solo('emsc')
    expect(shown(layers)).toEqual(NODES.filter((node) => node.attrs.lens === 'emsc'))
    expect(rows(layers).filter((row) => row.band === 'data' && row.shown).map((row) => row.id)).toEqual(['type:quake', 'emsc'])
    layers.solo('emsc')
    expect(shown(layers)).toHaveLength(6)
  })

  it('refuses to solo a relation, a derived or a foundation layer', () => {
    const layers = configured()
    ;[relationLayer('inRegion'), 'drops', 'coast'].forEach((id) => layers.solo(id))
    expect(layers.state.state.solo).toBeUndefined()
  })

  it('hides quakes below the magnitude minimum, and nothing at the bottom of the range', () => {
    const layers = configured()
    layers.setMinimum(typeLayer('quake'), 4.5)
    expect(shown(layers).filter((node) => node.kind === 'quake').map((node) => node.attrs.magnitude)).toEqual([6.1, 5.0])
    expect(shown(layers).some((node) => node.kind === 'region')).toBe(true)
    layers.setMinimum(typeLayer('quake'), 2.5)
    expect(shown(layers)).toHaveLength(6)
  })

  it('hides a sub-layer, the overlay, and a relation on their own', () => {
    const layers = configured()
    layers.setVisible('usgs', false)
    layers.setVisible('overlay', false)
    expect(shown(layers).filter((node) => node.kind === 'quake').map((node) => node.attrs.magnitude)).toEqual([6.1, 3.0, 4.4])
    layers.setVisible(relationLayer('inRegion'), false)
    expect(layers.visibleLink({ kind: 'inRegion' })).toBe(false)
    expect(layers.visibleLink({ kind: 'other' })).toBe(true)
  })

  it('lets a view patch an automatic layer by id, and keeps the viewer state across a reconfigure', () => {
    const layers = configured()
    expect(layers.rows({ nodes: [], links: [], kindLabel: String })[0]).toMatchObject({ id: 'type:quake', filter: { value: 2.5 } })
    layers.setVisible('emsc', false)
    layers.configure({ ...SETUP, layers: [] })
    expect(layers.isVisible('emsc')).toBe(false)
    expect(layers.minimum(typeLayer('quake'))).toBeUndefined()
  })

  it('lets a view patch an automatic layer without its label, and leaves out a new layer missing one', () => {
    const layers = new Layers()
    layers.configure({ ...SETUP, layers: [{ id: typeLayer('quake'), hint: 'by magnitude' }, { id: 'orphan', hint: 'no label or selection' }] })
    expect(layers.state.specs.find((spec) => spec.id === typeLayer('quake'))).toMatchObject({ label: 'Earthquakes', select: { type: 'quake' }, hint: 'by magnitude' })
    expect(layers.state.specs.some((spec) => spec.id === 'orphan')).toBe(false)
  })

  it('shows a link of several kinds while any of its kinds is shown, and counts it under each', () => {
    const layers = new Layers()
    layers.configure({ ...SETUP, linkKinds: [{ kind: 'inRegion', label: 'in' }, { kind: 'near', label: 'near' }] })
    const link = { kind: 'inRegion', kinds: ['inRegion', 'near'] }
    layers.setVisible(relationLayer('inRegion'), false)
    expect(layers.visibleLink(link)).toBe(true)
    layers.setVisible(relationLayer('near'), false)
    expect(layers.visibleLink(link)).toBe(false)
    const counts = layers.rows({ nodes: [], links: [link, { kind: 'near' }], kindLabel: String }).filter((row) => row.links).map((row) => [row.id, row.count])
    expect(counts).toEqual([[relationLayer('inRegion'), 1], [relationLayer('near'), 2]])
  })

  it('dims the relations a view lowers, strand by strand, and lets the viewer set them back', () => {
    const layers = new Layers()
    layers.configure({ ...SETUP, linkKinds: [{ kind: 'inRegion', label: 'in' }, { kind: 'near', label: 'near' }], layers: [{ id: relationLayer('near'), opacity: 0.2 }] })
    const link = { kind: 'inRegion', kinds: ['inRegion', 'near'] }
    expect(layers.strandOpacity(link)).toEqual([1, 0.2])
    expect(layers.rows({ nodes: [], links: [link], kindLabel: String }).filter((row) => row.links).map((row) => [row.id, row.opacity])).toEqual([[relationLayer('inRegion'), 1], [relationLayer('near'), 0.2]])
    layers.setOpacity(relationLayer('near'), 1)
    expect(layers.strandOpacity(link)).toEqual([1, 1])
  })

  it('starts a relation the ontology displays never as a hidden layer', () => {
    const layers = new Layers()
    layers.configure({ ...SETUP, linkKinds: [{ kind: 'inRegion', label: 'in', hidden: true }] })
    expect(layers.visibleLink({ kind: 'inRegion' })).toBe(false)
  })

  it('counts changes from the defaults, and resets to them', () => {
    const layers = configured()
    layers.setVisible('type:locator', true)
    layers.setVisible('coast', false)
    layers.setMinimum(typeLayer('quake'), 4)
    layers.solo('both')
    expect(layers.changed()).toBe(4)
    layers.reset()
    expect(layers.changed()).toBe(0)
    expect(layers.isKindHidden('locator')).toBe(true)
  })

  it('shows only some kinds for an agent, and every present kind again on null', () => {
    const layers = configured()
    layers.showOnlyKinds(['region'], ['quake', 'region', 'locator'])
    expect(shown(layers).map((node) => node.kind)).toEqual(['region'])
    layers.showOnlyKinds(null, ['quake', 'region', 'locator'])
    expect(shown(layers)).toHaveLength(NODES.length)
  })

  it('owes the credits of shown data layers with something in them and of shown foundation layers', () => {
    const layers = configured()
    expect(creditsOf(rows(layers))).toEqual(['USGS', 'EMSC', 'Natural Earth'])
    layers.solo('emsc')
    expect(creditsOf(rows(layers))).toEqual(['EMSC', 'Natural Earth'])
  })

  it('reports the derived layers on show with their opacity', () => {
    const layers = configured()
    expect(layers.derived().map((spec) => [spec.id, spec.opacity])).toEqual([['drops', 0.5]])
    layers.setOpacity('drops', 0.8)
    expect(layers.derived()[0].opacity).toBe(0.8)
    layers.setVisible('drops', false)
    expect(layers.derived()).toEqual([])
  })
})
