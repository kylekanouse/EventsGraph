// Everything here is a plain function from the shop's words to Events Graph's. To connect a system of your own, this is
// the file to change: what its things are called, what their states mean, what may be asked, and what may be done.

export const VERSION = '9'

export const CONTEXT = 'services'

const STATES = {
  Healthy: 'ok',
  Impaired: 'warning',
  Starting: 'warning',
  Crashed: 'critical',
}

export const manifest = {
  contractVersion: VERSION,
  oracle: { id: 'shop-operations', label: 'Demo: Shop operations', description: 'A small example system running beside Events Graph; its shop is invented' },
  contexts: [{
    id: CONTEXT,
    label: 'Services (live)',
    streamable: true,
    params: { type: 'object', properties: {} },
    fields: {
      node: [
        { key: 'state', label: 'State', role: 'health', health: STATES },
        { key: 'team', label: 'Team' },
        { key: 'restarts', label: 'Restarts', type: 'number' },
        { key: 'build', label: 'Build', type: 'number' },
      ],
      activity: [
        { key: 'ms', label: 'Took', type: 'number', unit: 'ms', role: 'primary' },
        { key: 'reason', label: 'Reason' },
      ],
    },
    kinds: {
      node: [{ kind: 'service', label: 'Service', plural: 'Services' }],
      link: [{ kind: 'needs', label: 'needs', inverseLabel: 'needed by', closeness: 'close' }],
      activity: [{ kind: 'call', label: 'Call', outcome: 'ok' }, { kind: 'crash', label: 'Crashed', outcome: 'error' }],
    },
    intents: [
      { intent: 'describe', label: 'Describe', on: 'service', effect: 'read', result: 'details' },
      { intent: 'cause', label: 'Find the cause', description: 'Says which crashed services are behind the current problems', target: 'scene', effect: 'read', result: 'message' },
      {
        intent: 'restart-service', label: 'Restart service', description: 'Starts a crashed service again; services that need it recover once it is running',
        on: 'service', match: { 'attrs.state': 'Crashed' }, effect: 'write', result: 'message',
        confirm: 'Restart {label}? It is {attrs.state}. Calls to it fail until it has started.',
      },
    ],
  }],
}

const stateOf = ({ process, condition }) => {
  if (process === 'crashed') { return 'Crashed' }
  if (process === 'starting') { return 'Starting' }
  return condition === 'healthy' ? 'Healthy' : 'Impaired'
}

export const toNode = (service) => ({
  id: service.name,
  label: service.name,
  kind: 'service',
  attrs: { state: stateOf(service), team: service.team, restarts: service.restarts, build: service.build },
})

export const toSnapshot = ({ services }, at) => ({
  type: 'snapshot',
  graph: {
    nodes: services.map(toNode),
    links: services.flatMap(({ name, needs }) => needs.map((needed) => ({ source: name, target: needed, kind: 'needs' }))),
  },
  at,
})

// A snapshot already holds every change up to its revision, so an earlier one that arrives late says nothing new.
export const toMessages = (event, snapshotRevision) => {
  if (event.type === 'CallObserved') {
    return [{ type: 'activity', activity: { id: `shop-${event.id}`, at: event.at, kind: 'call', source: event.from, target: event.to, attrs: { ms: event.ms }, ...(event.ok ? {} : { outcome: 'error' }) } }]
  }
  if (event.revision <= snapshotRevision) { return [] }
  const change = { type: 'delta', delta: { upsertNodes: [toNode(event.service)] }, at: event.at }
  if (event.type !== 'ServiceCrashed') { return [change] }
  return [change, { type: 'activity', activity: { id: `shop-${event.id}`, at: event.at, kind: 'crash', node: event.service.name, attrs: { reason: event.reason } } }]
}

const list = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export const toCause = ({ causes, starting }) => {
  if (!causes.length) {
    return { type: 'message', text: starting.length ? `Nothing is crashed now: ${list(starting)} ${starting.length === 1 ? 'is' : 'are'} starting, and what needs ${starting.length === 1 ? 'it' : 'them'} recovers after that.` : 'Nothing has crashed.' }
  }
  const crashed = causes.map(({ service }) => service), impaired = [...new Set(causes.flatMap((cause) => cause.impaired))]
  const one = crashed.length === 1
  return { type: 'message', text: `${list(crashed)} ${one ? 'has' : 'have'} crashed.${impaired.length ? ` ${list(impaired)} ${impaired.length === 1 ? 'is' : 'are'} impaired because of ${one ? 'it' : 'them'}.` : ''}` }
}

export const toDetails = ({ services }, name) => {
  const service = services.find((candidate) => candidate.name === name)
  if (!service) { return undefined }
  const needs = service.needs.map((needed) => services.find((candidate) => candidate.name === needed))
  return {
    type: 'details',
    details: {
      sections: [
        { title: 'Service', fields: [{ label: 'State', value: stateOf(service) }, { label: 'Team', value: service.team }, { label: 'Restarts', value: service.restarts }] },
        ...(needs.length ? [{ title: 'Needs', table: { columns: ['Service', 'State'], rows: needs.map((needed) => [needed.name, stateOf(needed)]) } }] : []),
      ],
    },
  }
}

// Accepted is all that can be said here. What the restart did arrives on the feed, for everyone watching.
export const toRestartAnswer = (name, { accepted, reason }) => ({ type: 'message', text: accepted ? `Restart of ${name} requested` : `Not restarted: ${reason}` })
