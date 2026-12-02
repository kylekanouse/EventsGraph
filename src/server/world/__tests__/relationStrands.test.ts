import { describe, expect, it } from 'vitest'
import { LinkSchema } from '../../../contract'
import World from '../../../compose/World'
import { factsOf } from '../../../compose/heldGraph'
import { diffGraphs } from '../../../compose/translate/graph'
import { compileProjection } from '../../../compose/translate/project'
import GraphState from '../../session/GraphState'

const plant = { type: 'Site', key: 'plant' }, hub = { type: 'Site', key: 'hub' }

const world = (order: Array<'a' | 'b'> = ['a', 'b']): World => {
  const w = new World({ precedence: ['a', 'b'] })
  const contributions = {
    a: { entities: [{ ...plant, props: {} }, { ...hub, props: {} }], relations: [{ type: 'supplies', from: plant, to: hub }] },
    b: { entities: [], relations: [{ type: 'ships-via', from: plant, to: hub }] },
  }
  order.forEach((source) => w.set(source, contributions[source]))
  return w
}

const strands = { source: 'Site:plant', target: 'Site:hub', kind: 'ships-via', kinds: ['ships-via', 'supplies'] }

describe('two relation types on one ordered pair', () => {

  it('project to one link that lists both kinds, in name order whichever source came first', () => {
    expect(compileProjection().graph(world()).links).toEqual([strands])
    expect(compileProjection().graph(world(['b', 'a'])).links).toEqual([strands])
  })

  it('keep a single relation as a plain link', () => {
    const w = new World({ precedence: ['a'] })
    w.set('a', { entities: [{ ...plant, props: {} }, { ...hub, props: {} }], relations: [{ type: 'supplies', from: plant, to: hub }] })
    expect(compileProjection().graph(w).links).toEqual([{ source: 'Site:plant', target: 'Site:hub', kind: 'supplies' }])
  })

  it('are accepted by the session as a snapshot', () => {
    const state = new GraphState()
    expect(state.applySnapshot(compileProjection().graph(world()))).toEqual({ ok: true })
    expect(state.link('Site:plant', 'Site:hub')).toEqual(strands)
  })

  it('keep both kinds through a delta', () => {
    const state = new GraphState()
    expect(state.applySnapshot({ nodes: [], links: [] })).toEqual({ ok: true })
    expect(state.applyDelta(diffGraphs({ nodes: [], links: [] }, compileProjection().graph(world())))).toEqual({ ok: true })
    expect(state.linkCount).toBe(1)
    expect(state.link('Site:plant', 'Site:hub')?.kinds).toEqual(['ships-via', 'supplies'])
  })

  it('turn back into one relation per kind when a feed is composed', () => {
    const { nodes, links } = compileProjection().graph(world())
    expect(factsOf(nodes, links).relations.map((r) => r.type)).toEqual(['ships-via', 'supplies'])
  })
})

describe('a link\'s kinds in the contract', () => {

  it('start with its kind, are distinct, and number at least two', () => {
    expect(LinkSchema.safeParse(strands).success).toBe(true)
    expect(LinkSchema.safeParse({ ...strands, kind: 'supplies' }).success).toBe(false)
    expect(LinkSchema.safeParse({ ...strands, kinds: ['ships-via', 'ships-via'] }).success).toBe(false)
    expect(LinkSchema.safeParse({ ...strands, kinds: ['ships-via'] }).success).toBe(false)
    expect(LinkSchema.safeParse({ source: 'a', target: 'b', kinds: ['x', 'y'] }).success).toBe(false)
  })
})
