import { CONTRACT_VERSION, ContextRequest, Link, Node, ParamsSchema } from '../../../../../../contract'
import { CloseFeed, FeedSend } from '../../../../../domain/IFeedContext'
import { constants } from '../../../../../constants'
import { Context } from '../../../Context'
import basic from '../data/mock.graph.data.basic.json'
import requestTypes from '../data/mock.graph.data.request-types.json'
import singleNode from '../data/mock.graph.data.single-node.json'

export const VARIANTS = ['basic', 'request', 'singleNode'] as const

export type Variant = typeof VARIANTS[number]

const GRAPHS: Record<Variant, { nodes: Node[], links: Link[] }> = { basic, request: requestTypes, singleNode }

/**
 * DummyDataBasic
 *
 * @description Fixed graphs: one snapshot of the chosen variant, then complete
 */

class DummyDataBasic extends Context {

  protected _id: string = constants.DUMMY_DATA_BASIC_CONTEXT_ID

  protected _label: string = 'Dummy data'

  protected _params: ParamsSchema = {
    type: 'object',
    properties: { variant: { type: 'string', title: 'Variant', enum: [...VARIANTS], default: 'basic' } },
  }

  public isStreamable(): boolean {
    return false
  }

  public openFeed(request: ContextRequest, send: FeedSend): CloseFeed {
    const variant: Variant = VARIANTS.includes(request.params?.variant) ? request.params.variant : 'basic'
    const envelope = { contractVersion: CONTRACT_VERSION, feed: this._id, seq: 0 }
    send({ ...envelope, type: 'snapshot', graph: GRAPHS[variant] })
    send({ ...envelope, type: 'complete' })
    return (): void => {}
  }
}

export default new DummyDataBasic()
