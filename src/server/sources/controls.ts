import { EMPTY_PARAMS_SCHEMA, ManifestContext, checkParams } from '../../contract'
import { logger } from '../platform/logger'
import { ControlDescriptor, OracleAdapter } from './OracleAdapter'

export interface ControlCaller {
  by: 'operator'
}

export interface ControlCall {
  oracleId: string
  adapter: OracleAdapter
  context: ManifestContext
  control: string
  params: unknown
  caller: ControlCaller
}

const audit = (call: ControlCall, outcome: 'ok' | 'refused' | 'failed', started: number, reason?: string): void => {
  logger.info({
    audit: 'control',
    by: call.caller.by,
    oracle: call.oracleId,
    context: call.context.id,
    control: call.control,
    paramKeys: call.params && typeof call.params === 'object' ? Object.keys(call.params) : [],
    outcome,
    ...(reason ? { reason } : {}),
    ms: Date.now() - started,
  }, 'control')
}

/**
 * ControlGate
 *
 * @description The write gate for controls: a control changes what every viewer of a context sees, so only the
 *              operator may run one, one at a time across the server, with params inside its schema. Every attempt
 *              leaves one audit line; parameter keys are logged, never their values.
 */

export default class ControlGate {

  private _inFlight: boolean = false

  async run(call: ControlCall): Promise<string> {

    const started = Date.now()
    let control: ControlDescriptor, params: Record<string, unknown>
    try {
      if (call.caller.by !== 'operator') { throw new Error('only the operator runs controls') }
      const found = call.adapter.controls?.(call.context).find((candidate) => candidate.id === call.control)
      if (!found || !call.adapter.control) { throw new Error(`${call.context.id} has no control ${call.control}`) }
      if (call.params !== undefined && (typeof call.params !== 'object' || call.params === null || Array.isArray(call.params))) { throw new Error('params must be an object') }
      const checked = checkParams(found.params ?? EMPTY_PARAMS_SCHEMA, (call.params ?? {}) as Record<string, unknown>)
      if (!checked.ok) { throw new Error(checked.reason) }
      if (this._inFlight) { throw new Error('another control is still running') }
      control = found
      params = checked.params
    } catch (err) {
      audit(call, 'refused', started, (err as Error).message)
      throw err
    }

    this._inFlight = true
    try {
      const text = await (call.adapter.control as NonNullable<OracleAdapter['control']>)(call.context, control, params)
      audit(call, 'ok', started)
      return text
    } catch (err) {
      audit(call, 'failed', started, (err as Error).message)
      throw err
    } finally {
      this._inFlight = false
    }
  }
}
