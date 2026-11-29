import { Translation, Window } from '../../contract'
import { Contribution, EntityFact, Props, Ref, RelationFact, Value } from '../World'
import { Evaluate, ExpressionError, compile, compileAll } from './expression'

export interface Occurrence {
  type: string
  on: Ref | { from: Ref, to: Ref }
  // Milliseconds since the epoch; undefined when the source does not say.
  at?: number
  magnitude?: number
  label?: string
  attrs?: Props
  window?: Window
}

export interface Translated {
  contribution: Contribution
  occurrences: Occurrence[]
  // Items that could not be read: no key, or a key of the wrong kind.
  dropped: number
}

// Rewrites a source's key into the deployment's, such as a mapping table naming one centre two ways.
export type Rekey = (type: string, key: string) => string

const keyOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined

const isValue = (value: unknown): value is Value => typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))

const propsOf = (expressions: Record<string, Evaluate>, item: unknown): Props => {
  const out: Props = {}
  Object.entries(expressions).forEach(([name, evaluate]) => {
    const value = evaluate(item)
    if (isValue(value)) { out[name] = value }
  })
  return out
}

const listAt = (evaluate: Evaluate, json: unknown, where: string): unknown[] => {
  const list = evaluate(json)
  if (list === undefined) { return [] }
  if (!Array.isArray(list)) { throw new Error(`${where} did not give a list`) }
  return list
}

const at = <T>(label: string, run: () => T): T => {
  try { return run() } catch (err) { throw new ExpressionError(`${label}: ${(err as Error).message}`) }
}

type CompiledOn =
  | { kind: 'one', type: string, key: Evaluate }
  | { kind: 'between', from: { type: string, key: Evaluate }, to: { type: string, key: Evaluate } }

export interface CompiledTranslation {
  translate(json: unknown, rekey?: Rekey): Translated
}

/**
 * compileTranslation
 *
 * @description A source's bindings, compiled once: each reads a list from the answer, then from each item an
 *              entity's type, key and properties, a relation's two ends, or an occurrence on one entity or between
 *              two. Throws at load for an expression that cannot be read. Translation itself never throws for an
 *              item; one it cannot key is dropped and counted.
 */

export const compileTranslation = (translation: Translation): CompiledTranslation => {

  const entities = (translation.entities ?? []).map((binding, i) => ({
    binding, from: at(`entities[${i}].from`, () => compile(binding.from)), key: at(`entities[${i}].key`, () => compile(binding.key)),
    properties: at(`entities[${i}].properties`, () => compileAll(binding.properties ?? {})),
  }))
  const relations = (translation.relations ?? []).map((binding, i) => ({
    binding, from: at(`relations[${i}].from`, () => compile(binding.from)),
    source: at(`relations[${i}].source`, () => compile(binding.source.key)), target: at(`relations[${i}].target`, () => compile(binding.target.key)),
  }))
  const occurrences = (translation.occurrences ?? []).map((binding, i) => {
    const target = binding.on
    const on: CompiledOn = 'key' in target
      ? { kind: 'one', type: target.type, key: at(`occurrences[${i}].on`, () => compile(target.key)) }
      : { kind: 'between', from: { type: target.from.type, key: at(`occurrences[${i}].on.from`, () => compile(target.from.key)) }, to: { type: target.to.type, key: at(`occurrences[${i}].on.to`, () => compile(target.to.key)) } }
    return {
      binding, on, from: at(`occurrences[${i}].from`, () => compile(binding.from)),
      at: binding.at ? at(`occurrences[${i}].at`, () => compile(binding.at as string)) : undefined,
      magnitude: binding.magnitude ? at(`occurrences[${i}].magnitude`, () => compile(binding.magnitude as string)) : undefined,
      label: binding.label ? at(`occurrences[${i}].label`, () => compile(binding.label as string)) : undefined,
      attrs: at(`occurrences[${i}].attrs`, () => compileAll(binding.attrs ?? {})),
    }
  })

  return {
    translate: (json, rekey = (_type, key) => key) => {
      let dropped = 0
      const ref = (type: string, evaluate: Evaluate, item: unknown): Ref | undefined => {
        const key = keyOf(evaluate(item))
        return key === undefined ? undefined : { type, key: rekey(type, key) }
      }
      const facts: EntityFact[] = [], links: RelationFact[] = [], happened: Occurrence[] = []

      entities.forEach(({ binding, from, key, properties }) => listAt(from, json, `entities ${binding.type}`).forEach((item) => {
        const found = ref(binding.type, key, item)
        if (!found) { dropped++; return }
        facts.push({ ...found, props: propsOf(properties, item) })
      }))
      relations.forEach(({ binding, from, source, target }) => listAt(from, json, `relations ${binding.type}`).forEach((item) => {
        const a = ref(binding.source.type, source, item), b = ref(binding.target.type, target, item)
        if (a && b) { links.push({ type: binding.type, from: a, to: b }) }
      }))
      occurrences.forEach((compiled) => listAt(compiled.from, json, `occurrences ${compiled.binding.type}`).forEach((item) => {
        const target = compiled.on
        const a = target.kind === 'one' ? ref(target.type, target.key, item) : ref(target.from.type, target.from.key, item)
        const b = target.kind === 'between' ? ref(target.to.type, target.to.key, item) : undefined
        const on = target.kind === 'one' ? a : a && b ? { from: a, to: b } : undefined
        if (!on) { dropped++; return }
        const when = compiled.at?.(item), size = compiled.magnitude?.(item), label = compiled.label?.(item)
        const attrs = propsOf(compiled.attrs, item)
        happened.push({
          type: compiled.binding.type, on,
          ...(typeof when === 'number' && Number.isFinite(when) ? { at: when } : {}),
          ...(typeof size === 'number' && Number.isFinite(size) ? { magnitude: size } : {}),
          ...(typeof label === 'string' ? { label } : {}),
          ...(Object.keys(attrs).length ? { attrs } : {}),
          ...(compiled.binding.window ? { window: compiled.binding.window } : {}),
        })
      }))

      return { contribution: { entities: facts, relations: links }, occurrences: happened, dropped }
    },
  }
}
