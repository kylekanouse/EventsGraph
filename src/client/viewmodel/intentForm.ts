import { ParamsCheck, ParamsSchema, checkParams } from '../../contract'
import { EntityRef } from './refs'
import { Store, createStore } from './store'

export type FormValues = Record<string, unknown>

export const formValues = (schema: ParamsSchema, initial: FormValues = {}): FormValues =>
  Object.fromEntries(Object.entries(schema.properties).map(([name, property]) => [
    name, initial[name] ?? property.default ?? (property.type === 'boolean' ? false : property.type === 'array' ? [] : ''),
  ]))

// Form inputs hold text; numbers and lists are turned back into the types the schema names before checking.
export const typedParams = (schema: ParamsSchema, values: FormValues): FormValues =>
  Object.fromEntries(Object.entries(schema.properties).map(([name, property]) => {
    const value = values[name]
    if ((property.type === 'number' || property.type === 'integer') && typeof value === 'string') {
      return [name, value.trim() === '' ? undefined : Number(value)]
    }
    if (property.type === 'array' && typeof value === 'string') {
      return [name, value.split(',').map((item) => item.trim()).filter(Boolean)]
    }
    return [name, value]
  }))

export const checkForm = (schema: ParamsSchema, values: FormValues): ParamsCheck => checkParams(schema, typedParams(schema, values))

export type FormTarget = 'scene' | EntityRef

export interface IntentFormState {
  intent: string
  label: string
  description?: string
  target: FormTarget
  schema: ParamsSchema
  values: FormValues
  problem?: string
}

export interface FormRead { intent: string, label: string, description?: string, params: ParamsSchema }

/**
 * IntentForm
 *
 * @description The one read a person is filling in parameters for, on the scene or on an entity. Values are checked
 *              against the read's schema before anything is sent; the server checks them again.
 */

export default class IntentForm {

  readonly store: Store<IntentFormState | undefined> = createStore<IntentFormState | undefined>(undefined)

  get state(): IntentFormState | undefined { return this.store.get() }

  open(read: FormRead, target: FormTarget, initial: FormValues = {}): void {
    this.store.set({
      intent: read.intent, label: read.label, ...(read.description ? { description: read.description } : {}),
      target, schema: read.params, values: formValues(read.params, initial),
    })
  }

  set(name: string, value: unknown): void {
    const state = this.state
    if (state) { this.store.set({ ...state, values: { ...state.values, [name]: value }, problem: undefined }) }
  }

  refuse(problem: string): void {
    const state = this.state
    if (state) { this.store.set({ ...state, problem }) }
  }

  // The params to send, or undefined with the reason shown on the form.
  check(): { state: IntentFormState, params: Record<string, unknown> } | undefined {
    const state = this.state
    if (!state) { return undefined }
    const checked = checkForm(state.schema, state.values)
    if (!checked.ok) { this.refuse(checked.reason); return undefined }
    return { state, params: checked.params }
  }

  close(): void { this.store.set(undefined) }
}
