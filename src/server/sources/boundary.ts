import { ContractLimits, DEFAULT_LIMITS, ManifestContext, Payload } from '../../contract'
import { logger } from '../platform/logger'
import { FieldPolicy, declaredPolicy } from '../../compose/policy/fieldPolicy'
import { checkPayload, payloadSchema } from '../../compose/policy/payload'
import { Close, OracleAdapter, PayloadSink, Subscriber } from './OracleAdapter'

// What the boundary saw, for the feed's health: a payload let through, one outside the contract or with a link it
// removed, or one dropped over the rate limit.
export interface BoundaryEvent {
  type: 'received' | 'invalid' | 'rateLimited'
  at: number
  // Why a payload was refused or changed.
  reason?: string
}

export type BoundaryReport = (event: BoundaryEvent) => void

// Which declared actions may run. `allow` lists reads; `write` lists actions treated as writes whatever the source
// declares; `allowWrite` lists writes that may run once a person agrees. Without one, the source is code in this
// repository and its reads may run.
export interface ActionPolicy {
  allow: string[]
  write: string[]
  allowWrite?: string[]
}

export interface SourcePolicy {
  // Attrs keys allowed through. Without one, the context's declared manifest fields are the policy.
  fieldPolicy?: FieldPolicy
  actions?: ActionPolicy
  limits: ContractLimits
  maxPayloadsPerSecond: number
  // A source that keeps sending invalid payloads is given up on rather than logged forever.
  maxInvalidPayloads: number
}

export const DEFAULT_POLICY: SourcePolicy = { limits: DEFAULT_LIMITS, maxPayloadsPerSecond: 200, maxInvalidPayloads: 20 }

export { payloadSchema }

/**
 * openThroughBoundary
 *
 * @description Opens one feed of an adapter with every payload checked the same way, whatever the source: the
 *              contract schema within the policy's limits, the field policy, the URL policy, and a rate limit.
 *              Completion and errors are never rate limited, so a feed can always end. The returned close is safe
 *              to call twice.
 */

export const openThroughBoundary = async (
  oracleId: string,
  adapter: OracleAdapter,
  context: ManifestContext,
  params: Record<string, unknown>,
  policy: SourcePolicy,
  sink: (payload: Payload) => void,
  report: BoundaryReport = () => {},
  subscriber?: Subscriber,
): Promise<Close> => {

  const fields: FieldPolicy = policy.fieldPolicy ?? declaredPolicy(context.fields) ?? {}

  let close: Close | undefined,
      ended = false,
      invalid = 0,
      dropped = 0,
      strippedLogged = false,
      tokens = policy.maxPayloadsPerSecond,
      refilledAt = Date.now()

  const end = (): void => {
    if (ended) { return }
    ended = true
    close?.()
  }

  const admit = (): boolean => {
    const now = Date.now()
    tokens = Math.min(policy.maxPayloadsPerSecond, tokens + (now - refilledAt) * policy.maxPayloadsPerSecond / 1000)
    refilledAt = now
    if (tokens < 1) { return false }
    tokens -= 1
    return true
  }

  const guarded: PayloadSink = (raw: unknown): void => {

    if (ended) { return }

    const checked = checkPayload(raw, policy.limits, fields)
    if (!checked.ok) {
      report({ type: 'invalid', at: Date.now(), reason: checked.issues.slice(0, 3).join('; ') })
      logger.warn({ oracle: oracleId, context: context.id, issues: checked.issues }, 'source: payload outside the contract dropped')
      // Without its snapshot a feed has nothing to build on, so an invalid one ends the feed at once.
      if ((raw as { type?: unknown } | undefined)?.type === 'snapshot') {
        const reason = checked.issues.slice(0, 3).join('; ')
        sink({ type: 'error', code: 'invalid-snapshot', message: `The source sent a snapshot outside the contract: ${reason}`.slice(0, policy.limits.maxTextLength) })
        end()
        return
      }
      if (++invalid > policy.maxInvalidPayloads) {
        sink({ type: 'error', code: 'invalid-payloads', message: 'The source keeps sending payloads outside the contract' })
        end()
      }
      return
    }

    const terminal = checked.payload.type === 'complete' || checked.payload.type === 'error'
    if (!terminal && !admit()) {
      report({ type: 'rateLimited', at: Date.now() })
      if (dropped++ % 100 === 0) { logger.warn({ oracle: oracleId, context: context.id, dropped }, 'source: over its payload rate, dropping') }
      return
    }

    const { payload, stripped } = checked
    if (stripped) {
      report({ type: 'invalid', at: Date.now(), reason: 'a node url that is not http(s) was removed' })
      if (!strippedLogged) { logger.warn({ oracle: oracleId, context: context.id, stripped }, 'source: node url that is not http(s) removed') }
      strippedLogged = true
    }

    report({ type: 'received', at: Date.now() })
    sink(payload)
  }

  const opened = await adapter.open(context, params, guarded, subscriber)
  close = opened
  // The feed may have failed while the adapter was still opening it.
  if (ended) { opened() }
  return end
}
