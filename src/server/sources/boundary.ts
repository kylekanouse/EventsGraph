import { ContractLimits, DEFAULT_LIMITS, ManifestContext, Payload, createSchemas } from '../../contract'
import { logger } from '../platform/logger'
import { FieldPolicy, applyFieldPolicy } from './fieldPolicy'
import { Close, OracleAdapter, PayloadSink } from './OracleAdapter'

export interface SourcePolicy {
  // Attrs keys allowed through. Without one, the context's declared manifest fields are the policy.
  fieldPolicy?: FieldPolicy
  limits: ContractLimits
  maxPayloadsPerSecond: number
  // A source that keeps sending invalid payloads is given up on rather than logged forever.
  maxInvalidPayloads: number
}

export const DEFAULT_POLICY: SourcePolicy = { limits: DEFAULT_LIMITS, maxPayloadsPerSecond: 200, maxInvalidPayloads: 20 }

const schemasFor = new Map<ContractLimits, ReturnType<typeof createSchemas>['Payload']>()

const payloadSchema = (limits: ContractLimits) => {
  let schema = schemasFor.get(limits)
  if (!schema) { schema = createSchemas(limits).Payload; schemasFor.set(limits, schema) }
  return schema
}

/**
 * openThroughBoundary
 *
 * @description Opens one feed of an adapter with every payload checked the same way, whatever the source: the
 *              contract schema within the policy's limits, the field policy, and a rate limit. Completion and
 *              errors are never rate limited, so a feed can always end. The returned close is safe to call twice.
 */

export const openThroughBoundary = async (
  oracleId: string,
  adapter: OracleAdapter,
  context: ManifestContext,
  params: Record<string, unknown>,
  policy: SourcePolicy,
  sink: (payload: Payload) => void,
): Promise<Close> => {

  const schema = payloadSchema(policy.limits)
  const fields: FieldPolicy = policy.fieldPolicy ?? context.fields ?? {}

  let close: Close | undefined,
      ended = false,
      invalid = 0,
      dropped = 0,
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

    const checked = schema.safeParse(raw)
    if (!checked.success) {
      logger.warn({ oracle: oracleId, context: context.id, issues: checked.error.issues.slice(0, 5) }, 'source: payload outside the contract dropped')
      // Without its snapshot a feed has nothing to build on, so an invalid one ends the feed at once.
      if ((raw as { type?: unknown } | undefined)?.type === 'snapshot') {
        const reason = checked.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')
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

    const terminal = checked.data.type === 'complete' || checked.data.type === 'error'
    if (!terminal && !admit()) {
      if (dropped++ % 100 === 0) { logger.warn({ oracle: oracleId, context: context.id, dropped }, 'source: over its payload rate, dropping') }
      return
    }

    sink(applyFieldPolicy(checked.data, fields))
  }

  const opened = await adapter.open(context, params, guarded)
  close = opened
  // The feed may have failed while the adapter was still opening it.
  if (ended) { opened() }
  return end
}
