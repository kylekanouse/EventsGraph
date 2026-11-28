import { v4 as uuidv4 } from 'uuid'
import GraphState, { GraphLimits } from './GraphState'

export type FeedStatus = 'opening' | 'live' | 'completed' | 'failed' | 'closed'

export interface ContextRef {
  oracleId: string
  contextId: string
}

/**
 * FeedSubscription
 *
 * @description One feed a session has open: its context, status, the close handle its source gave it, the seq
 *              of the last message sent to the viewer, and for a v2 feed the graph sent so far.
 */

export default class FeedSubscription {

  readonly feed           : string                  = uuidv4()

  readonly context        : ContextRef

  readonly params         : Record<string, unknown>

  readonly contractVersion: '1' | '2'

  // v1 streams keep no state here: the client chains their nodes itself.
  readonly graph          : GraphState | undefined

  status                 : FeedStatus              = 'opening'

  private _seq            : number                  = 0

  private _close          : (() => void) | undefined

  constructor(context: ContextRef, params: Record<string, unknown>, contractVersion: '1' | '2', limits?: GraphLimits) {
    this.context          = context
    this.params           = params
    this.contractVersion  = contractVersion
    this.graph            = (contractVersion === '2') ? new GraphState(limits) : undefined
  }

  get seq(): number { return this._seq }

  get isOpen(): boolean { return this.status === 'opening' || this.status === 'live' }

  nextSeq(): number { return ++this._seq }

  // A source may hand over its close handle after the viewer already closed the feed; it is called at once then.
  attachClose(close: () => void): void {
    if (!this.isOpen) { close(); return }
    this._close = close
  }

  end(status: Exclude<FeedStatus, 'opening' | 'live'>): void {
    if (!this.isOpen) { return }
    this.status = status
    const close = this._close
    this._close = undefined
    close?.()
  }
}
