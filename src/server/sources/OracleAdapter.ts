import { ActionDescriptor, Link, Manifest, ManifestContext, Node } from '../../contract'

// Payloads arrive unchecked: deciding what is valid is the feed boundary's job, not the adapter's.
export type PayloadSink = (payload: unknown) => void

export type Close = () => void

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
  open(context: ManifestContext, params: Record<string, unknown>, sink: PayloadSink): Close | Promise<Close>
  // Runs a declared action and answers unchecked, as a sink receives payloads; the action broker checks the answer.
  run?(context: ManifestContext, action: ActionDescriptor, target: Node | Link | undefined, params: Record<string, unknown>): Promise<unknown>
}
