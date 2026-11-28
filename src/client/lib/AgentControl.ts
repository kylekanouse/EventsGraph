import { Socket } from 'socket.io-client'
import { ContextRequest } from '../../contract'
import EventsGraph from './EventsGraph'

type Answer = { ok: true, [key: string]: unknown } | { ok: false, reason: string }

interface AgentCommand {
  command?: unknown
  request?: ContextRequest
  node?: unknown
  kinds?: unknown
  kind?: unknown
  limit?: unknown
}

// The viewer opts in with ?agent in the URL; nothing is offered to an agent otherwise.
export const agentControlFromQuery = (search: string): boolean => new URLSearchParams(search).has('agent')

/**
 * AgentControl
 *
 * @description Lets an agent act on this viewer's scene, through the server's control service, once the viewer has
 *              allowed it. Feeds are requested through the same path as the HUD.
 */

export default class AgentControl {

  private _socket         : Socket

  private _graph          : () => EventsGraph | null

  private _request        : (request: ContextRequest) => void

  constructor(socket: Socket, graph: () => EventsGraph | null, request: (request: ContextRequest) => void) {
    this._socket  = socket
    this._graph   = graph
    this._request = request
  }

  private _answer(command: AgentCommand): Answer {

    const graph = this._graph()
    if (!graph) { return { ok: false, reason: 'the scene is not ready' } }

    switch (command.command) {
      case 'openFeed':
        if (!command.request) { return { ok: false, reason: 'no request' } }
        this._request(command.request)
        return { ok: true }
      case 'focusNode':
        if (typeof command.node !== 'string') { return { ok: false, reason: 'no node named' } }
        return graph.focusNodeByRef(command.node)
      case 'filterKinds': {
        const kinds = Array.isArray(command.kinds) ? command.kinds.filter((kind): kind is string => typeof kind === 'string') : null
        return { ok: true, ...graph.setKindFilter(kinds) }
      }
      case 'describeScene':
        return {
          ok: true,
          ...graph.describeScene({
            kind: typeof command.kind === 'string' ? command.kind : undefined,
            limit: typeof command.limit === 'number' ? command.limit : undefined,
          }),
        }
      default:
        return { ok: false, reason: `unknown command ${String(command.command)}` }
    }
  }

  // Sent again on every connect, since a reconnect is a new session on the server.
  start(): AgentControl {
    const allow = (): void => { this._socket.emit('agentControl', { allow: true }) }
    this._socket.on('connect', allow)
    if (this._socket.connected) { allow() }
    this._socket.on('agentCommand', (command: AgentCommand, ack?: (answer: Answer) => void): void => {
      let answer: Answer
      try {
        answer = this._answer(command || {})
      } catch (err) {
        answer = { ok: false, reason: (err as Error).message }
      }
      if (typeof ack === 'function') { ack(answer) }
    })
    return this
  }

  dispose(): void {
    this._socket.off('agentCommand')
    this._socket.emit('agentControl', { allow: false })
  }
}
