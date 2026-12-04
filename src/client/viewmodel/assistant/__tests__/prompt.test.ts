import { describe, it, expect } from 'vitest'
import { catalogueBlock, exampleCall, exampleParams } from '../prompt'
import type { CatalogueAction } from '../ports'
import { catalogue } from './fixtures'

const search: CatalogueAction = {
  id: 'search', label: 'Search', effect: 'read', target: 'node',
  params: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer', default: 10 } }, required: ['query'] },
}

describe('exampleCall', () => {

  it('names required parameters with a typed placeholder and optional ones by their default', () => {
    expect(exampleCall(search)).toBe('run_read {"action":"search","node":"<handle>","params":{"query":"<string>","limit":10}}')
  })

  it('takes the first enum value, and leaves non-string placeholders unquoted', () => {
    const action: CatalogueAction = {
      id: 'sample', label: 'Sample', effect: 'read', target: 'scene',
      params: { type: 'object', properties: { size: { type: 'number' }, order: { type: 'string', enum: ['asc', 'desc'] }, exact: { type: 'boolean' } }, required: ['size', 'order', 'exact'] },
    }
    expect(exampleCall(action)).toBe('run_read {"action":"sample","params":{"size":<number>,"order":"asc","exact":<boolean>}}')
  })

  it('writes an array from its item enum, or as a list of strings', () => {
    const action: CatalogueAction = {
      id: 'tagged', label: 'Tagged', effect: 'read', target: 'link',
      params: { type: 'object', properties: { tags: { type: 'array', items: { type: 'string', enum: ['red', 'blue'] } }, words: { type: 'array', items: { type: 'string' } } }, required: ['tags', 'words'] },
    }
    expect(exampleCall(action)).toBe('run_read {"action":"tagged","link":"<handle>","params":{"tags":["red"],"words":["<string>"]}}')
  })

  it('stops adding optional parameters at the length cap, but always names the required ones', () => {
    const properties = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`option_${i}`, { type: 'string' as const, default: 'x'.repeat(20) }]))
    const action: CatalogueAction = { id: 'wide', label: 'Wide', effect: 'read', target: 'scene', params: { type: 'object', properties: { ...properties, needed: { type: 'string' } }, required: ['needed'] } }
    const example = exampleCall(action) as string
    expect(example.length).toBeLessThanOrEqual(300)
    expect(example).toContain('"needed":"<string>"')
    expect(example).toContain('"option_0"')
    expect(example).not.toContain('"option_29"')
  })

  it('gives no example for a read without parameters, and the context block shows one only where there is', () => {
    expect(exampleCall({ id: 'expand', label: 'Expand', effect: 'read', target: 'node' })).toBeUndefined()
    const block = catalogueBlock({ ...catalogue(), actions: [{ id: 'expand', label: 'Expand', effect: 'read', target: 'node' }, search] })
    expect(block).toContain('expand: Expand, on node; search: Search, on node. Call: run_read {"action":"search"')
  })

  it('includes a parameter asked for, even an optional one', () => {
    expect(exampleParams({ type: 'object', properties: { a: { type: 'string' }, b: { type: 'integer' } } }, 10, ['b'])).toBe('{"b":<integer>}')
  })
})
