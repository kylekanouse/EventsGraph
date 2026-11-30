import { Socket } from 'socket.io-client'
import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import { CommandAnswer, SceneCommands, compactDetails, refName } from '../viewmodel/sceneCommands'
import { EntityRef } from '../viewmodel/refs'

interface AgentCommand {
  command?: unknown
  request?: OpenFeedRequest
  node?: unknown
  link?: unknown
  kinds?: unknown
  kind?: unknown
  limit?: unknown
  query?: unknown
  view?: unknown
}

// The viewer opts in with ?agent in the URL; nothing is offered to an agent otherwise.
export const agentControlFromQuery = (search: string): boolean => new URLSearchParams(search).has('agent')

const linkOf = (value: unknown): EntityRef | undefined => {
  const link = value as { source?: unknown, target?: unknown } | undefined
  return link && typeof link.source === 'string' && typeof link.target === 'string' ? { link: { source: link.source, target: link.target } } : undefined
}

/**
 * AgentControl
 *
 * @description Lets an agent act on this viewer's scene, through the server's control service, once the viewer has
 *              allowed it. Feeds are requested through the same path as the HUD.
 */

export default class AgentControl {

  private _socket         : Socket

  private _scene          : SceneCommands

  private _request        : (request: OpenFeedRequest) => Promise<OpenFeedAnswer>

  constructor(socket: Socket, scene: SceneCommands, request: (request: OpenFeedRequest) => Promise<OpenFeedAnswer>) {
    this._socket  = socket
    this._scene   = scene
    this._request = request
  }

  private _entity(command: AgentCommand): { ok: true, ref: EntityRef } | { ok: false, reason: string } {
    if (typeof command.node === 'string') { return this._scene.resolveNode(command.node) }
    const link = linkOf(command.link)
    if (!link) { return { ok: false, reason: 'no node or link named' } }
    return this._scene.exists(link) ? { ok: true, ref: link } : { ok: false, reason: `no link ${refName(link)} in the scene` }
  }

  private async _answer(command: AgentCommand): Promise<CommandAnswer> {

    const scene = this._scene

    switch (command.command) {
      case 'openFeed': {
        if (!command.request) { return { ok: false, reason: 'no request' } }
        const opened = await this._request(command.request)
        return opened.ok ? { ok: true, feed: opened.feed } : opened
      }
      case 'focusNode': {
        if (typeof command.node !== 'string') { return { ok: false, reason: 'no node named' } }
        const resolved = scene.resolveNode(command.node)
        return resolved.ok ? scene.focus(resolved.ref) : resolved
      }
      case 'filterKinds': {
        const kinds = Array.isArray(command.kinds) ? command.kinds.filter((kind): kind is string => typeof kind === 'string') : null
        return { ok: true, ...scene.filterKinds(kinds) }
      }
      case 'describeScene':
        return {
          ok: true,
          ...scene.describeScene({
            kind: typeof command.kind === 'string' ? command.kind : undefined,
            limit: typeof command.limit === 'number' ? command.limit : undefined,
          }),
        }
      case 'describeEntity': {
        const entity = this._entity(command)
        if (!entity.ok) { return entity }
        const details = scene.details(entity.ref)
        return details ? { ok: true, details: compactDetails(details, refName) } : { ok: false, reason: `${refName(entity.ref)} is no longer in the scene` }
      }
      case 'find': {
        if (typeof command.query !== 'string') { return { ok: false, reason: 'no query' } }
        return { ok: true, nodes: scene.find(command.query, typeof command.limit === 'number' ? command.limit : undefined) }
      }
      case 'chooseView':
        if (typeof command.view !== 'string') { return { ok: false, reason: 'no view named' } }
        return scene.chooseView(command.view)
      case 'home':
        scene.home()
        return { ok: true }
      default:
        return { ok: false, reason: `unknown command ${String(command.command)}` }
    }
  }

  // Sent again on every connect, since a reconnect is a new session on the server.
  start(): AgentControl {
    const allow = (): void => { this._socket.emit('agentControl', { allow: true }) }
    this._socket.on('connect', allow)
    if (this._socket.connected) { allow() }
    this._socket.on('agentCommand', (command: AgentCommand, ack?: (answer: CommandAnswer) => void): void => {
      this._answer(command || {})
        .catch((err: unknown): CommandAnswer => ({ ok: false, reason: (err as Error).message }))
        .then((answer) => { if (typeof ack === 'function') { ack(answer) } })
    })
    return this
  }

  dispose(): void {
    this._socket.off('agentCommand')
    this._socket.emit('agentControl', { allow: false })
  }
}
