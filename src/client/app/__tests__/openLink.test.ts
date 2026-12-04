import { describe, expect, it } from 'vitest'
import { openFromQuery } from '../openLink'

describe('openFromQuery', () => {

  it('names a context and the params to fill its form with', () => {
    const p = encodeURIComponent(JSON.stringify({ services: 12, tags: ['a'] }))
    expect(openFromQuery(`?open=mesh/topology&p=${p}`)).toEqual({ oracle: 'mesh', context: 'topology', params: { services: 12, tags: ['a'] } })
    expect(openFromQuery('?view=map&open=mathematics/times-tables')).toEqual({ oracle: 'mathematics', context: 'times-tables', params: {} })
    expect(openFromQuery('?open=a/b/c')).toEqual({ oracle: 'a', context: 'b/c', params: {} })
  })

  it('leaves out params that are not a JSON object, and ignores a link that names no context', () => {
    expect(openFromQuery('?open=mesh/topology&p=%7Bnot json')).toEqual({ oracle: 'mesh', context: 'topology', params: {} })
    expect(openFromQuery('?open=mesh/topology&p=%5B1%5D')).toEqual({ oracle: 'mesh', context: 'topology', params: {} })
    expect(openFromQuery('?open=mesh')).toBeUndefined()
    expect(openFromQuery('?open=/topology')).toBeUndefined()
    expect(openFromQuery('?open=mesh/')).toBeUndefined()
    expect(openFromQuery(`?open=${'x'.repeat(101)}/topology`)).toBeUndefined()
    expect(openFromQuery('')).toBeUndefined()
  })
})
