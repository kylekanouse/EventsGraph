import { ContractLimits, Payload, createSchemas } from '../../contract'
import { FieldPolicy, applyFieldPolicy } from './fieldPolicy'
import { applyUrlPolicy } from './urlPolicy'

export type CheckedPayload =
  | { ok: true, payload: Payload, stripped: number }
  | { ok: false, issues: string[] }

const schemas = new Map<ContractLimits, ReturnType<typeof createSchemas>['Payload']>()

export const payloadSchema = (limits: ContractLimits) => {
  let schema = schemas.get(limits)
  if (!schema) { schema = createSchemas(limits).Payload; schemas.set(limits, schema) }
  return schema
}

/**
 * checkPayload
 *
 * @description What any source's payload must pass before it is merged or shown, wherever it is read: the contract
 *              within the limits, the field policy (none keeps every attr), and the URL policy (only http(s) node
 *              urls). The same check runs on the server's feed boundary and on a browser's own sources.
 */

export const checkPayload = (raw: unknown, limits: ContractLimits, fields?: FieldPolicy): CheckedPayload => {
  const checked = payloadSchema(limits).safeParse(raw)
  if (!checked.success) { return { ok: false, issues: checked.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')} ${issue.message}`) } }
  const { payload, stripped } = applyUrlPolicy(fields ? applyFieldPolicy(checked.data, fields) : checked.data)
  return { ok: true, payload, stripped }
}
