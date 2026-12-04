import { describe, it, expect } from 'vitest'
import { DetailsDocumentSchema, IntentSchema, ManifestSchema, RunIntentRequestSchema, SourceManifestSchema, UriTemplateSchema, appliesTo, expandTemplate, expandsSafely, intentOf, renderConfirm, templateVars } from '..'

describe('intents', () => {

  const ok = (intent: Record<string, unknown>) => IntentSchema.safeParse({ intent: 'a', label: 'A', ...intent }).success

  it('requires a url for navigate and nothing else, and a confirmation for write; a scene intent names no type', () => {
    expect(ok({ effect: 'navigate', url: 'https://dash.example.com/s/{id}' })).toBe(true)
    expect(ok({ effect: 'navigate' })).toBe(false)
    expect(ok({ effect: 'navigate', url: 'https://dash.example.com/', result: 'details' })).toBe(false)
    expect(ok({ effect: 'read', result: 'delta' })).toBe(true)
    expect(ok({ effect: 'read', result: 'details', url: 'https://x.example.com/' })).toBe(false)
    expect(ok({ effect: 'read', result: 'message', target: 'scene', on: 'service' })).toBe(false)
    expect(ok({ effect: 'write', result: 'message' })).toBe(false)
    expect(ok({ effect: 'write', result: 'message', confirm: 'Restarts the service' })).toBe(true)
  })

  it('reserves describe for a read of details on a node or link', () => {
    expect(ok({ intent: 'describe', effect: 'read', result: 'details' })).toBe(true)
    expect(ok({ intent: 'describe', effect: 'read', result: 'delta' })).toBe(false)
    expect(ok({ intent: 'describe', effect: 'read', result: 'details', target: 'scene' })).toBe(false)
  })

  it('keeps intent ids unique per context, and takes actions only from a source before contract 8', () => {
    const intent = { intent: 'a', label: 'A', effect: 'read', result: 'message' }
    const manifest = (intents: unknown[]) => ManifestSchema.safeParse({ contractVersion: '8', oracle: { id: 'o', label: 'O' }, contexts: [{ id: 'c', label: 'C', streamable: true, intents }] }).success
    expect(manifest([intent])).toBe(true)
    expect(manifest([intent, intent])).toBe(false)
    const action = { id: 'a', label: 'A', target: 'node', effect: 'read', result: 'message' }
    const source = (version: string, context: Record<string, unknown>) => SourceManifestSchema.safeParse({ contractVersion: version, oracle: { id: 'o', label: 'O' }, contexts: [{ id: 'c', label: 'C', streamable: true, ...context }] }).success
    expect([source('7', { actions: [action] }), source('8', { actions: [action] }), source('8', { intents: [intent] }), source('7', { intents: [intent] })]).toEqual([true, false, true, false])
  })

  it('applies to its kind of target, its type and the values its match names', () => {
    const intent = { on: 'Quake', match: { 'attrs.inUsgs': true } }
    expect(appliesTo(intent, 'node', { kind: 'Quake', attrs: { inUsgs: true } })).toBe(true)
    expect(appliesTo(intent, 'node', { kind: 'Quake', attrs: { inUsgs: false } })).toBe(false)
    expect(appliesTo(intent, 'node', { kind: 'Region' })).toBe(false)
    expect(appliesTo(intent, 'link', { kind: 'Quake', attrs: { inUsgs: true } })).toBe(false)
    expect(appliesTo({ target: 'scene' }, 'scene')).toBe(true)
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
    expect(RunIntentRequestSchema.safeParse({ feed: 'f', intent: 'describe', target: { node: 'a' } }).success).toBe(true)
    expect(RunIntentRequestSchema.safeParse({ feed: 'f', intent: 'x', target: { link: { source: 'a', target: 'b' } } }).success).toBe(true)
    expect(RunIntentRequestSchema.safeParse({ feed: 'f', intent: 'x', target: { node: 'a', scene: true } }).success).toBe(false)
    expect(RunIntentRequestSchema.safeParse({ feed: 'f', intent: 'x', target: { url: 'http://x' } }).success).toBe(false)
  })
})

describe('intentOf', () => {
  it('gives an older action the intent it is, losing nothing', () => {
    expect(intentOf({ id: 'trace', label: 'Trace', target: 'node', match: { kind: 'Plant' }, effect: 'read', result: 'delta' })).toEqual({ intent: 'trace', label: 'Trace', target: 'node', on: 'Plant', effect: 'read', result: 'delta' })
    expect(intentOf({ id: 'open', label: 'Open', target: 'node', match: { kind: 'Quake', 'attrs.inUsgs': true }, effect: 'navigate', url: 'https://example.org/{id}' }))
      .toEqual({ intent: 'open', label: 'Open', target: 'node', on: 'Quake', match: { 'attrs.inUsgs': true }, effect: 'navigate', url: 'https://example.org/{id}' })
    expect(intentOf({ id: 'all', label: 'All', target: 'scene', effect: 'read', result: 'message' })).toEqual({ intent: 'all', label: 'All', target: 'scene', effect: 'read', result: 'message' })
    ;[intentOf({ id: 'w', label: 'W', target: 'link', match: { 'attrs.x': 1 }, effect: 'write', result: 'message', confirm: 'Yes', description: 'd'.repeat(1500) })].forEach((intent) => expect(IntentSchema.safeParse(intent).success).toBe(true))
  })
})

describe('renderConfirm', () => {

  const write = { label: 'Acknowledge', confirm: 'Acknowledge {label} ({kind}, owned by {attrs.owner}) for {params.minutes} minutes?' }
  const node = { id: 'db-1', label: 'Orders DB', kind: 'database', attrs: { owner: 'team-a' } }

  it('fills in the label, kind, attributes and params as plain text', () => {
    expect(renderConfirm(write, node, { minutes: 30 })).toBe('Acknowledge Orders DB (database, owned by team-a) for 30 minutes?')
    expect(renderConfirm({ label: 'X', confirm: 'Close {label}' }, { source: 'a', target: 'b' }, {})).toBe('Close a → b')
  })

  it('leaves other braces as written, and a missing value empty', () => {
    expect(renderConfirm({ label: 'X', confirm: 'Set {id} and {attrs.missing}{params.nope} in {json}' }, node, {})).toBe('Set {id} and  in {json}')
  })

  it('turns control characters into spaces and cuts each value to 100 characters', () => {
    const text = renderConfirm({ label: 'X', confirm: '{params.note}|{label}' }, { label: 'a\nb\u0007c' }, { note: 'y'.repeat(150) })
    expect(text).toBe('y'.repeat(99) + '…|a b c')
  })

  it('names the intent, target and params of a write the source gave no text for, or the whole scene', () => {
    expect(renderConfirm({ label: 'Restart' }, node, { force: true, hosts: ['a', 'b'] })).toBe('Restart on Orders DB, with force true, hosts a, b. This changes data at the source.')
    expect(renderConfirm({ label: 'Purge' }, undefined, {})).toBe('Purge on the whole scene. This changes data at the source.')
  })
})
