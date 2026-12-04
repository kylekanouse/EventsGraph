import type { ContextCatalogue, ModelEvent, ModelPort, ModelRequest, ScenePort, SceneFacts, ToolExecutor, ToolOutcome, ResolvedToolCall, UndoRecord } from '../ports'
import type { EntityRef } from '../../refs'
import { refKey } from '../../refs'

// A model that answers each call with the next scripted list of events, and keeps every request it was sent.
export const scriptedModel = (script: Array<ModelEvent[] | ((request: ModelRequest) => ModelEvent[])>) => {
  const requests: ModelRequest[] = []
  let at = 0
  const port: ModelPort = {
    id: 'scripted',
    capabilities: async () => ({ tools: true, thinking: true, vision: false }),
    async *stream(request, signal) {
      requests.push(JSON.parse(JSON.stringify(request)))
      const step = script[at++]
      if (!step) { throw new Error('the script ran out') }
      for (const event of typeof step === 'function' ? step(request) : step) {
        if (signal.aborted) { return }
        await Promise.resolve()
        yield event
      }
    },
  }
  return { port, requests }
}

export const text = (value: string): ModelEvent[] => [{ type: 'text', delta: value }, { type: 'done', reason: 'stop' }]

export const call = (name: string, args: Record<string, unknown>, callId: string = `c-${name}`): ModelEvent[] => [{ type: 'tool_call', callId, name, arguments: args }, { type: 'done', reason: 'tool_calls' }]

export const catalogue = (key: string = 'src/ctx'): ContextCatalogue => ({
  key,
  title: 'Services (live)',
  kinds: [{ kind: 'service', label: 'Service', plural: 'Services' }, { kind: 'database', label: 'Database', plural: 'Databases' }],
  relations: [{ kind: 'calls', label: 'calls' }],
  events: [{ kind: 'request', label: 'Request' }],
  actions: [{ id: 'expand', label: 'Expand', effect: 'read', target: 'node' }, { id: 'summary', label: 'Summary', effect: 'read', target: 'scene' }],
  views: [{ id: 'map', label: 'Map' }, { id: 'graph', label: 'Graph' }],
  sources: [{ oracle: 'src', context: 'ctx', label: 'Services (live)' }, { oracle: 'src', context: 'other', label: 'Other' }],
})

export const NODES: Record<string, { title: string, kind: string }> = {
  a: { title: 'Alpha', kind: 'service' },
  b: { title: 'Beta', kind: 'service' },
  d: { title: 'Store', kind: 'database' },
}

export const fakeScene = (overrides: { catalogue?: () => ContextCatalogue, facts?: Partial<SceneFacts> } = {}) => {
  const present = new Set(Object.keys(NODES))
  const scene: ScenePort & { present: Set<string> } = {
    present,
    catalogue: overrides.catalogue ?? (() => catalogue()),
    facts: () => ({
      kindsOff: [],
      overview: {
        nodes: present.size,
        kinds: [{ kind: 'service', label: 'Services', count: 2 }, { kind: 'database', label: 'Database', count: 1 }],
        health: { ok: 2, critical: 1 },
        worst: [{ ref: { node: 'd' }, title: 'Store', errors60s: 3, health: 'critical' }],
      },
      legend: [],
      rate: 1.5,
      errors60s: 3,
      ...overrides.facts,
    }),
    exists: (ref: EntityRef) => 'node' in ref && present.has(ref.node),
    title: (ref: EntityRef) => 'node' in ref ? NODES[ref.node]?.title ?? ref.node : refKey(ref),
    actionsOf: (ref: EntityRef) => 'node' in ref && NODES[ref.node]?.kind === 'database' ? ['expand'] : [],
  }
  return scene
}

export const fakeTools = (answer: (call: ResolvedToolCall) => ToolOutcome = (c) => ({ ok: true, result: { tool: c.spec.id }, summary: `${c.spec.id} done` })) => {
  const runs: ResolvedToolCall[] = []
  const undone: UndoRecord[] = []
  const tools: ToolExecutor = {
    run: async (c) => { runs.push(c); return answer(c) },
    undo: (record) => { undone.push(record) },
  }
  return { tools, runs, undone }
}
