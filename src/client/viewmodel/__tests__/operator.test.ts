import { describe, expect, it } from 'vitest'
import OperatorConsole, { Answer, ControlListing, OperatorPort, TokenStore, choicesOf, describeChanges, describeGap } from '../operator'

const LISTING: ControlListing[] = [{
  oracle: 'quakes', context: 'live', controls: [
    { id: 'disconnect', label: 'Disconnect an agency', params: { properties: { agency: { type: 'string', enum: ['usgs', 'emsc'] } }, required: ['agency'] } },
    { id: 'flush', label: 'Flush' },
    { id: 'tune', label: 'Tune', params: { properties: { rate: { type: 'number' } } } },
  ],
}]

const memoryTokens = (initial?: string): TokenStore & { token?: string } => {
  const store: TokenStore & { token?: string } = { token: initial, load: () => store.token, save: (token) => { store.token = token } }
  return store
}

const port = (good: string, calls: string[] = []): OperatorPort => ({
  gaps: async () => ({ ok: true, value: [{ kind: 'inferred', of: 'outcome', oracle: 'demo', context: 'main', occurrence: 'Ping' }] }),
  refresh: async (token) => token === good ? { ok: true, value: { ready: 2, total: 3, gaps: [] } } : { ok: false, status: 401, reason: 'operator token required' },
  reload: async (token) => token === good
    ? { ok: true, value: { changes: { added: ['three'], removed: ['one'], replaced: ['two'], kept: [], ontology: true }, ready: 2, total: 3, gaps: [] } }
    : { ok: false, status: 401, reason: 'operator token required' },
  list: async (token): Promise<Answer<ControlListing[]>> => token === good ? { ok: true, value: LISTING } : { ok: false, status: 401, reason: 'operator token required' },
  run: async (token, oracle, context, control, params): Promise<Answer<string>> => {
    calls.push(`${oracle}/${context}/${control} ${JSON.stringify(params)}`)
    return token === good ? { ok: true, value: 'Disconnected usgs' } : { ok: false, status: 401, reason: 'operator token required' }
  },
})

describe('choicesOf', () => {

  it('makes one choice per value of a lone enumerated parameter, one for no parameters, and none otherwise', () => {
    expect(choicesOf(LISTING).map((choice) => [choice.label, choice.params])).toEqual([
      ['Disconnect an agency: usgs', { agency: 'usgs' }],
      ['Disconnect an agency: emsc', { agency: 'emsc' }],
      ['Flush', {}],
    ])
  })
})

describe('OperatorConsole', () => {

  it('is not offered to a viewer unless the page asks for it or a session token is kept', () => {
    expect(new OperatorConsole(port('t'), memoryTokens(), false).state.offered).toBe(false)
    expect(new OperatorConsole(port('t'), memoryTokens(), true).state.offered).toBe(true)
    expect(new OperatorConsole(port('t'), memoryTokens('t'), false).state.offered).toBe(true)
  })

  it('keeps a token the server accepts, runs a control with it, and reports what it did', async () => {
    const calls: string[] = [], tokens = memoryTokens()
    const operator = new OperatorConsole(port('secret', calls), tokens, true)
    expect(await operator.signIn('secret')).toBe(true)
    expect([operator.state.signedIn, tokens.token, operator.state.choices.length]).toEqual([true, 'secret', 3])
    await operator.run(operator.state.choices[0])
    expect(calls).toEqual(['quakes/live/disconnect {"agency":"usgs"}'])
    expect(operator.state.note).toEqual({ kind: 'info', text: 'Disconnected usgs' })
  })

  it('forgets a token the server refuses, at sign-in or later', async () => {
    const tokens = memoryTokens()
    const operator = new OperatorConsole(port('secret'), tokens, true)
    expect(await operator.signIn('guess')).toBe(false)
    expect([operator.state.signedIn, tokens.token, operator.state.note?.kind]).toEqual([false, undefined, 'error'])
    await operator.signIn('secret')
    tokens.token = 'rotated'
    await operator.run(operator.state.choices[0])
    expect([operator.state.signedIn, tokens.token]).toEqual([false, undefined])
  })

  it('lists the gaps for the operator once signed in, and drops them at sign-out', async () => {
    const operator = new OperatorConsole(port('secret'), memoryTokens(), true)
    await operator.signIn('secret')
    expect(operator.state.gaps.map(describeGap)).toEqual(['demo/main: Ping declares no outcome, so viewers take it as ok'])
    operator.signOut()
    expect(operator.state.gaps).toEqual([])
  })

  it('says what replaces a dropped channel, which slots to declare, and where a declared slot wraps', () => {
    expect(describeGap({ kind: 'dropped', of: 'presentation', oracle: 'old', context: 'live', channel: 'links.color', count: 2, instead: 'an identity slot on the relation type' }))
      .toBe('old/live: its manifest\'s links.color (2 rules) is no longer read; instead, an identity slot on the relation type')
    expect(describeGap({ kind: 'shared', of: 'identity', oracle: 'o', context: 'c', slot: 3, types: ['Pump', 'Valve'], free: [1, 2], proposal: [{ type: 'Valve', identity: 1 }] }))
      .toBe('o/c: Pump, Valve share identity colour 3; declare Valve identity 1')
    expect(describeGap({ kind: 'shared', of: 'identity', oracle: 'o', context: 'c', slot: 3, types: ['Pump', 'Valve'], free: [], proposal: [] }))
      .toBe('o/c: Pump, Valve share identity colour 3; every slot is taken in this context')
    expect(describeGap({ kind: 'wrapped', of: 'identity', type: 'Pump', declared: 9, drawn: 1 })).toBe('Pump: identity 9 is past the palette\'s 8 slots, so it draws as 1')
  })

  it('re-reads the sources, saying how many it could read, and shows the gaps afterwards', async () => {
    const operator = new OperatorConsole(port('secret'), memoryTokens(), true)
    await operator.signIn('secret')
    await operator.refresh()
    expect(operator.state).toMatchObject({ gaps: [], note: { kind: 'info', text: 'Read 2 of 3 sources' } })
  })

  it('reloads the configuration, saying what changed', async () => {
    const operator = new OperatorConsole(port('secret'), memoryTokens(), true)
    await operator.signIn('secret')
    await operator.reload()
    expect(operator.state.note).toEqual({ kind: 'info', text: 'Reloaded: added three; replaced two; removed one; took up the changed ontology. Read 2 of 3 sources' })
    expect(describeChanges({ added: [], removed: [], replaced: [], kept: ['a'], ontology: false })).toBe('Reloaded: nothing changed')
  })

  it('signs in again from a token kept earlier in the session', async () => {
    const operator = new OperatorConsole(port('secret'), memoryTokens('secret'), false)
    await operator.resume()
    expect(operator.state.signedIn).toBe(true)
  })
})
