import Session, { SessionTransport } from './Session'

/**
 * SessionRegistry
 *
 * @description The open sessions, one per Socket.IO connection
 */

export default class SessionRegistry {

  private _sessions: Map<string, Session> = new Map()

  get size(): number { return this._sessions.size }

  open(id: string, transport: SessionTransport): Session {
    this._sessions.get(id)?.closeAll()
    const session = new Session(id, transport)
    this._sessions.set(id, session)
    return session
  }

  get(id: string): Session | undefined { return this._sessions.get(id) }

  close(id: string): void {
    this._sessions.get(id)?.closeAll()
    this._sessions.delete(id)
  }
}
