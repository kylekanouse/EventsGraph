import { describe, it, expect } from 'vitest'
import { tools, toolSchema, toolsFor } from '../tools'

// Ollama does not show Gemma 4 a parameter with one of these names (Ollama issue #18468).
const HIDDEN_NAMES = ['description', 'type', 'properties', 'required', 'nullable']

const LEGACY_MCP = ['close_feed', 'describe_scene', 'filter_kinds', 'focus_node', 'list_oracles', 'list_sessions', 'open_feed', 'query_world', 'run_intent']

const surfaces = tools().flatMap((spec) => [spec.assistant, spec.mcp].flatMap((surface) => surface ? [{ spec, surface }] : []))

describe('the tool contract', () => {

  it('names every tool once, in snake_case, per audience', () => {
    const ids = tools().map((spec) => spec.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const audience of ['assistant', 'mcp'] as const) {
      const names = toolsFor(audience).map((spec) => spec[audience].name)
      expect(new Set(names).size).toBe(names.length)
    }
    expect(surfaces.filter(({ surface }) => !/^[a-z]+(_[a-z]+)*$/.test(surface.name)).map(({ surface }) => surface.name)).toEqual([])
  })

  it('keeps every MCP tool name agents already use', () => {
    expect(toolsFor('mcp').map((spec) => spec.mcp.name)).toEqual(expect.arrayContaining(LEGACY_MCP))
  })

  it('gives the assistant no parameter a local model would not see', () => {
    const hidden = toolsFor('assistant').flatMap((spec) => Object.keys(spec.assistant.input.shape).filter((key) => HIDDEN_NAMES.includes(key)).map((key) => `${spec.id}.${key}`))
    expect(hidden).toEqual([])
  })

  it('converts every input to a JSON Schema object', () => {
    for (const { surface } of surfaces) {
      const schema = toolSchema(surface.input)
      expect(schema.type, surface.name).toBe('object')
      expect(schema.$schema).toBeUndefined()
    }
  })

  it('lets the assistant only propose a write, and offers it no closing of feeds and no way to reach an arbitrary URL', () => {
    const names = toolsFor('assistant').map((spec) => spec.assistant.name)
    expect(names).not.toEqual(expect.arrayContaining(['close_feed']))
    expect(names.filter((name) => /write|navigate|url|close|add/.test(name))).toEqual(['propose_write'])
    expect(toolsFor('assistant').filter((spec) => spec.risk === 'write').map((spec) => spec.id)).toEqual(['propose_write'])
  })

  it('offers agents no write', () => {
    expect(toolsFor('mcp').filter((spec) => spec.risk === 'write' || /write/.test(spec.mcp.name))).toEqual([])
  })

  it('marks what changes data as consequential and only view changes as view', () => {
    const risk = Object.fromEntries(tools().map((spec) => [spec.id, spec.risk]))
    expect(risk).toMatchObject({ open_context: 'consequential', run_read: 'consequential', run_intent: 'consequential', close_feeds: 'consequential', focus: 'view', filter_kinds: 'view', choose_view: 'view', home: 'view' })
    expect(tools().filter((spec) => spec.risk === 'view').every((spec) => spec.runsIn === 'page')).toBe(true)
  })

  it('names in its descriptions only tools of the same audience', () => {
    const texts = (value: unknown): string[] => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(texts) : []
    for (const audience of ['assistant', 'mcp'] as const) {
      const names = toolsFor(audience).map((spec) => spec[audience].name)
      const named = toolsFor(audience).flatMap((spec) => [spec[audience].description, ...texts(toolSchema(spec[audience].input))]
        .flatMap((text) => text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])
        .map((name) => `${spec[audience].name}: ${name}`))
      expect(named.filter((entry) => !names.includes(entry.split(': ')[1])), audience).toEqual([])
    }
  })

  it('takes assistant entities as handles', () => {
    const focus = toolsFor('assistant').find((spec) => spec.id === 'focus')?.assistant.input
    expect(focus?.safeParse({ node: 'n12' }).success).toBe(true)
    expect(focus?.safeParse({ node: 'Quake:abc' }).success).toBe(false)
    expect(focus?.safeParse({ link: 'l3' }).success).toBe(true)
    expect(focus?.safeParse({ link: 'n3' }).success).toBe(false)
  })
})
