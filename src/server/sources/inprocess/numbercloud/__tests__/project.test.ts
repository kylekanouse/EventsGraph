import { describe, expect, it } from 'vitest'
import { fieldKey } from '../../../../../contract'
import { graphFor, nodeOf } from '../adapter/project'
import { fields } from '../manifest'

describe('the number cloud projection', () => {

  it('sends only declared attrs, with decimal ids and spiral radii in 0..1', () => {
    const declared = { node: new Set(fields.node?.map(fieldKey)), link: new Set(fields.link?.map(fieldKey)) }
    const { nodes, links } = graphFor('xl')
    expect(nodes).toHaveLength(19999)
    nodes.forEach((node) => {
      expect(node.id).toMatch(/^[1-9]\d*$/)
      Object.keys(node.attrs ?? {}).forEach((key) => expect(declared.node.has(key)).toBe(true))
      const r = node.attrs?.spiralR as number
      expect(r).toBeGreaterThan(0)
      expect(r).toBeLessThanOrEqual(1)
    })
    links.forEach((link) => Object.keys(link.attrs ?? {}).forEach((key) => expect(declared.link.has(key)).toBe(true)))
  })

  it('describes a number by its factorisation, level and smallest prime', () => {
    expect(nodeOf(360, 20000, 72)).toMatchObject({
      id: '360', label: '360', kind: 'Composite',
      attrs: { factors: '2³ · 3² · 5', omega: 6, distinct: 3, divisors: 24, smallestPrime: '2' },
    })
    expect(nodeOf(13, 20000, 6)).toMatchObject({ kind: 'Prime', attrs: { factors: '13', smallestPrime: '11+', divisors: 2 } })
    expect(nodeOf(1024, 20000, 172)).toMatchObject({ kind: 'PrimePower', attrs: { factors: '2¹⁰', omega: 10 } })
    expect(nodeOf(20000, 20000, 2262).attrs?.spiralR).toBe(1)
  })

  it('places each number on its line, by its prime count and its departure from n / ln n, and on the Ulam spiral', () => {
    const nodes = new Map(graphFor('xl').nodes.map((node) => [node.id, node.attrs ?? {}]))
    expect(nodes.get('2')).toMatchObject({ value: 2, primes: 1, departure: -1.885, ulamX: 1, ulamZ: 0 })
    expect(nodes.get('10000')).toMatchObject({ value: 10000, primes: 1229, departure: Math.round((1229 - 10000 / Math.log(10000)) * 1000) / 1000 })
    expect(nodes.get('20000')).toMatchObject({ primes: 2262 })
    expect(nodes.get('9')).toMatchObject({ ulamX: 1, ulamZ: -1 })
    expect(nodes.get('5')).toMatchObject({ ulamX: -1, ulamZ: 1 })
    const xs = [...nodes.values()].map((a) => a.ulamX as number), zs = [...nodes.values()].map((a) => a.ulamZ as number)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]).toEqual([-70, 71, -70, 70])
  })

  it('puts the perfect squares on one ray of the spiral', () => {
    expect([4, 9, 144, 10000].map((n) => nodeOf(n, 20000, 0).attrs?.spiralTurn)).toEqual([0, 0, 0, 0])
  })
})
