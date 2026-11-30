import { ActionCaller, ActionDescriptor, Link, Manifest, ManifestContext, Node, ParamsSchema } from '../../contract'

// Payloads arrive unchecked: deciding what is valid is the feed boundary's job, not the adapter's.
export type PayloadSink = (payload: unknown) => void

export type Close = () => void

// The viewer a feed or an action is for: a session and one of its feeds. Sources that keep state per viewer key it
// on this; others ignore it.
export interface Subscriber {
  session: string
  feed: string
  // Who asked, when the subscriber is running an action.
  by?: ActionCaller
}

export const subscriberKey = (subscriber: Subscriber): string => `${subscriber.session}/${subscriber.feed}`

// A change to Events Graph's own shared state for a context, such as connecting or disconnecting what it reads:
// it reaches every viewer, so only the operator runs it.
export interface ControlDescriptor {
  id: string
  label: string
  description?: string
  params?: ParamsSchema
}

/**
 * OracleAdapter
 *
 * @description The port every source implements: describe its contexts and open one. Adapters translate their
 *              transport (in-process code, HTTP + SSE, MCP) and nothing else.
 */

export interface OracleAdapter {
  readonly id: string
  // Undefined while the source cannot be reached.
  manifest(): Manifest | undefined
  refresh?(): Promise<boolean>
  open(context: ManifestContext, params: Record<string, unknown>, sink: PayloadSink, subscriber?: Subscriber): Close | Promise<Close>
  // Runs a declared action and answers unchecked, as a sink receives payloads; the action broker checks the answer.
  run?(context: ManifestContext, action: ActionDescriptor, target: Node | Link | undefined, params: Record<string, unknown>, subscriber?: Subscriber): Promise<unknown>
  controls?(context: ManifestContext): ControlDescriptor[]
  // Runs a control the operator chose, with params already checked, and says what it did.
  control?(context: ManifestContext, control: ControlDescriptor, params: Record<string, unknown>): Promise<string>
}
