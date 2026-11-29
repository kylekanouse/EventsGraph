import { describe, it, expect } from 'vitest'
import { ActionDescriptorSchema, DetailsDocumentSchema, ManifestSchema, RunActionRequestSchema, UriTemplateSchema, expandTemplate, expandsSafely, templateVars } from '..'

describe('action descriptors', () => {

  const ok = (action: Record<string, unknown>) => ActionDescriptorSchema.safeParse({ id: 'a', label: 'A', target: 'node', ...action }).success

  it('requires a url for navigate and nothing else, a result for read, and a confirmation for write', () => {
    expect(ok({ effect: 'navigate', url: 'https://dash.example.com/s/{id}' })).toBe(true)
    expect(ok({ effect: 'navigate' })).toBe(false)
    expect(ok({ effect: 'navigate', url: 'https://dash.example.com/', result: 'details' })).toBe(false)
    expect(ok({ effect: 'read', result: 'delta' })).toBe(true)
    expect(ok({ effect: 'read' })).toBe(false)
    expect(ok({ effect: 'read', result: 'details', url: 'https://x.example.com/' })).toBe(false)
    expect(ok({ effect: 'write', result: 'message' })).toBe(false)
    expect(ok({ effect: 'write', result: 'message', confirm: 'Restarts the service' })).toBe(true)
  })

  it('reserves describe for a read of details on a node or link', () => {
    expect(ok({ id: 'describe', effect: 'read', result: 'details' })).toBe(true)
    expect(ok({ id: 'describe', effect: 'read', result: 'delta' })).toBe(false)
    expect(ok({ id: 'describe', effect: 'read', result: 'details', target: 'scene' })).toBe(false)
  })

  it('keeps action ids unique per context', () => {
    const action = { id: 'a', label: 'A', target: 'node', effect: 'read', result: 'message' }
    const manifest = (actions: unknown[]) => ManifestSchema.safeParse({ contractVersion: '3', oracle: { id: 'o', label: 'O' }, contexts: [{ id: 'c', label: 'C', streamable: true, actions }] }).success
    expect(manifest([action])).toBe(true)
    expect(manifest([action, action])).toBe(false)
  })
})

describe('URI templates', () => {

  it('accept only a literal http(s) origin and level 1 expressions of known variables', () => {
    expect(UriTemplateSchema.safeParse('https://dash.example.com/s/{id}?owner={attrs.owner}').success).toBe(true)
    expect(UriTemplateSchema.safeParse('javascript:alert({id})').success).toBe(false)
    expect(UriTemplateSchema.safeParse('https://{attrs.host}/').success).toBe(false)
    expect(UriTemplateSchema.safeParse('https://dash.example.com{id}').success).toBe(false)
    expect(UriTemplateSchema.safeParse('https://dash.example.com/{+id}').success).toBe(false)
    expect(UriTemplateSchema.safeParse('https://dash.example.com/{secret}').success).toBe(false)
    expect(UriTemplateSchema.safeParse('https://dash.example.com/{id').success).toBe(false)
  })

  it('percent-encode values so an attribute cannot change the host or path structure', () => {
    const template = 'https://dash.example.com/s/{id}?owner={attrs.owner}'
    const vars = templateVars({ id: '../../@evil.example/x?y#z', attrs: { owner: 'a b&c' } })
    expect(expandTemplate(template, vars)).toBe('https://dash.example.com/s/..%2F..%2F%40evil.example%2Fx%3Fy%23z?owner=a%20b%26c')
    expect(expandsSafely(template, vars)).toBe(expandTemplate(template, vars))
    expect(expandTemplate('https://dash.example.com/{label}', {})).toBe('https://dash.example.com/')
  })
})

describe('details documents and requests', () => {

  it('bound sections, rows and links, and take only http(s) links', () => {
    expect(DetailsDocumentSchema.safeParse({ sections: [
      { title: 'Facts', fields: [{ label: 'Uptime', value: 99.9, unit: '%' }] },
      { title: 'Deploys', table: { columns: ['when', 'who'], rows: [['today', 'team-1']] } },
      { title: 'Elsewhere', links: [{ title: 'Dashboard', url: 'https://dash.example.com/s/1' }] },
    ] }).success).toBe(true)
    expect(DetailsDocumentSchema.safeParse({ sections: [{ title: 'Bad', links: [{ title: 'x', url: 'javascript:alert(1)' }] }] }).success).toBe(false)
    expect(DetailsDocumentSchema.safeParse({ sections: Array.from({ length: 13 }, () => ({ title: 't', fields: [] })) }).success).toBe(false)
    expect(DetailsDocumentSchema.safeParse({ sections: [{ title: 't', table: { columns: ['a'], rows: Array.from({ length: 201 }, () => ['x']) } }] }).success).toBe(false)
  })

  it('names one target: a node, a link, or the scene', () => {
    expect(RunActionRequestSchema.safeParse({ feed: 'f', action: 'describe', target: { node: 'a' } }).success).toBe(true)
    expect(RunActionRequestSchema.safeParse({ feed: 'f', action: 'x', target: { link: { source: 'a', target: 'b' } } }).success).toBe(true)
    expect(RunActionRequestSchema.safeParse({ feed: 'f', action: 'x', target: { node: 'a', scene: true } }).success).toBe(false)
    expect(RunActionRequestSchema.safeParse({ feed: 'f', action: 'x', target: { url: 'http://x' } }).success).toBe(false)
  })
})
