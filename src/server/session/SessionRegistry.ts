import { GraphLimits } from './GraphState'
import Session, { SessionTransport } from './Session'

/**
 * SessionRegistry
 *
 * @description The open sessions, one per Socket.IO connection
 */

export default class SessionRegistry {

  private _sessions: Map<string, Session> = new Map()

  private _graphLimits: GraphLimits | undefined

  constructor(graphLimits?: GraphLimits) {
    this._graphLimits = graphLimits
  }

  get size(): number { return this._sessions.size }

  open(id: string, transport: SessionTransport): Session {
    this._sessions.get(id)?.closeAll()
    const session = new Session(id, transport, this._graphLimits)
    this._sessions.set(id, session)
    return session
  }

  get(id: string): Session | undefined { return this._sessions.get(id) }

  list(): Session[] { return [...this._sessions.values()] }

  close(id: string): void {
    this._sessions.get(id)?.closeAll()
    this._sessions.delete(id)
  }
}
