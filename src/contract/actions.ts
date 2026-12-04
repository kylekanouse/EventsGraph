import { z } from './zod'
import { MatchSchema } from './encoding'
import { ParamsSchemaSchema } from './params'
import { DEFAULT_LIMITS, DeltaSchema } from './schemas'
import type { Intent } from './ontology'

const Id = z.string().min(1).max(256)

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

const Text = z.string().max(DEFAULT_LIMITS.maxTextLength)

export const HttpUrlSchema = z.string().max(2000).regex(/^https?:\/\/[^\s]+$/i, 'an http or https URL')

// RFC 6570 level 1 only, with the scheme and authority literal, so expanded values can never move the request to
// another host or scheme.
const TEMPLATE_ORIGIN = /^https?:\/\/[^/{}?#\s]+/i
const TEMPLATE_EXPRESSION = /\{([^{}]*)\}/g
const TEMPLATE_VARIABLE = /^(id|kind|label|source|target|attrs\.[A-Za-z0-9_-]{1,100})$/

export const UriTemplateSchema = z.string().max(2000).superRefine((template, ctx) => {
  if (!TEMPLATE_ORIGIN.test(template)) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'a template must start with a literal http(s) scheme and host' }); return }
  const origin = (template.match(TEMPLATE_ORIGIN) as RegExpMatchArray)[0]
  const rest = template.slice(origin.length)
  if (rest && !/^[/?#]/.test(rest)) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'the host must be literal' }) }
  for (const match of rest.matchAll(TEMPLATE_EXPRESSION)) {
    if (!TEMPLATE_VARIABLE.test(match[1])) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: `{${match[1]}} is not a level 1 expression of id, kind, label, source, target or attrs.<key>` }) }
  }
  if (rest.replace(TEMPLATE_EXPRESSION, '').match(/[{}]/)) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'unbalanced braces' }) }
})

// What contract 7 and earlier called an action: the port translates it to an intent (`intentOf`).
export const LegacyActionSchema = z.object({
  id: Key,
  label: Label,
  description: Text.optional(),
  target: z.enum(['node', 'link', 'scene']),
  match: MatchSchema.optional(),
  effect: z.enum(['navigate', 'read', 'write']),
  url: UriTemplateSchema.optional(),
  params: ParamsSchemaSchema.optional(),
  result: z.enum(['details', 'delta', 'message']).optional(),
  confirm: Text.optional(),
}).strict().superRefine((action, ctx) => {
  const issue = (message: string): void => { ctx.addIssue({ code: z.ZodIssueCode.custom, message }) }
  if (action.effect === 'navigate') {
    if (!action.url) { issue('a navigate action needs a url') }
    if (action.params || action.result) { issue('a navigate action runs in the browser, so it takes neither params nor result') }
  } else {
    if (action.url) { issue('only a navigate action has a url') }
    if (!action.result) { issue('a read or write action says what comes back in result') }
  }
  if (action.effect === 'write' && !action.confirm) { issue('a write action says what the viewer agrees to in confirm') }
  if (action.id === 'describe' && (action.effect !== 'read' || action.result !== 'details' || action.target === 'scene')) {
    issue('describe is reserved: a read on a node or link whose result is details')
  }
})

const Value = z.union([Text, z.number().finite(), z.boolean()])

const Title = z.string().min(1).max(200)

export const DetailsSectionSchema = z.union([
  z.object({ title: Title, fields: z.array(z.object({ label: Title, value: Value, unit: z.string().max(20).optional() }).strict()).max(50) }).strict(),
  z.object({ title: Title, table: z.object({ columns: z.array(Title).min(1).max(20), rows: z.array(z.array(Value).max(20)).max(200) }).strict() }).strict(),
  z.object({ title: Title, links: z.array(z.object({ title: Title, url: HttpUrlSchema }).strict()).max(20) }).strict(),
])

export const DetailsDocumentSchema = z.object({ sections: z.array(DetailsSectionSchema).max(12) }).strict()

export const ActionTargetSchema = z.union([
  z.object({ node: Id }).strict(),
  z.object({ link: z.object({ source: Id, target: Id }).strict() }).strict(),
  z.object({ scene: z.literal(true) }).strict(),
])

export const RunIntentRequestSchema = z.object({
  feed: Id,
  intent: Key,
  target: ActionTargetSchema,
  params: z.record(z.string(), z.unknown()).optional().default({}),
  // Sent by the viewer's in-app assistant, whose actions have a budget of their own.
  by: z.literal('assistant').optional(),
}).strict()

// What Events Graph posts to a remote source's intent endpoint; it never says which session or feed asked.
export const SourceIntentRequestSchema = z.object({
  target: ActionTargetSchema,
  params: z.record(z.string(), z.unknown()),
}).strict()

// What a source answers: checked by the broker before anything reaches the session or a viewer.
export const ActionResultSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('details'), details: DetailsDocumentSchema }).strict(),
  z.object({ type: z.literal('delta'), delta: DeltaSchema, at: z.string().datetime({ offset: true }).optional() }).strict(),
  z.object({ type: z.literal('message'), text: z.string().min(1).max(DEFAULT_LIMITS.maxTextLength) }).strict(),
])

export type LegacyAction = z.infer<typeof LegacyActionSchema>
export type DetailsSection = z.infer<typeof DetailsSectionSchema>
export type DetailsDocument = z.infer<typeof DetailsDocumentSchema>
export type ActionTarget = z.infer<typeof ActionTargetSchema>
export type RunIntentRequest = z.infer<typeof RunIntentRequestSchema>
export type ActionResult = z.infer<typeof ActionResultSchema>
export type SourceIntentRequest = z.infer<typeof SourceIntentRequestSchema>

// Who asked for an intent to run: the viewer, an agent acting on the viewer's scene, or the viewer's in-app assistant.
export type ActionCaller = 'viewer' | 'agent' | 'assistant'

// How long the server waits for a read's answer before it aborts the call and answers that the source did not; a
// source's own timeout can only shorten it. The page waits a little longer, so the server always answers first.
export const ACTION_DEADLINE_MS: number = 30000

export type RunIntentAnswer =
  | { ok: true, result: { type: 'details', details: DetailsDocument } | { type: 'delta', changed: number } | { type: 'message', text: string } | ConfirmResult }
  | { ok: false, reason: string }

// A write is not run when asked: the server answers with the text the person agrees to and a single-use token, and
// runs it only when the page sends the token back with confirmIntent before expiresAt.
export type ConfirmResult = { type: 'confirm', token: string, text: string, expiresAt: string }

const Token = z.string().min(1).max(100)

export const ConfirmIntentRequestSchema = z.object({ token: Token }).strict()

export const CancelIntentRequestSchema = z.object({ token: Token }).strict()

export type ConfirmIntentRequest = z.infer<typeof ConfirmIntentRequestSchema>

const CONFIRM_VALUE_CHARS: number = 100

const CONFIRM_PLACEHOLDER = /\{(label|kind|attrs\.[A-Za-z0-9_-]{1,100}|params\.[A-Za-z0-9_-]{1,100})\}/g

const plain = (value: unknown): string => {
  const text = Array.isArray(value) ? value.map(plain).join(', ')
    : value === undefined || value === null ? ''
    : typeof value === 'object' ? JSON.stringify(value) : String(value)
  const clean = [...text].map((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f ? c : ' ').join('')
  return clean.length > CONFIRM_VALUE_CHARS ? clean.slice(0, CONFIRM_VALUE_CHARS - 1) + '…' : clean
}

export interface ConfirmTarget { label?: string, id?: string, source?: string, target?: string, kind?: string, attrs?: Record<string, unknown> }

/**
 * renderConfirm
 *
 * @description The text a person agrees to before a write runs: the source's confirm with {label}, {kind},
 *              {attrs.<key>} and {params.<key>} filled in as plain text, each value cut to 100 characters; other
 *              braces stay as written. A write the source did not declare one for (an operator made it a write)
 *              gets a text naming the intent, its target and its params.
 */

export const renderConfirm = (intent: Pick<Intent, 'label' | 'confirm'>, target: ConfirmTarget | undefined, params: Record<string, unknown>): string => {
  const label = target ? target.label ?? target.id ?? (target.source !== undefined ? `${target.source} → ${target.target}` : '') : ''
  const text = intent.confirm
    ? intent.confirm.replace(CONFIRM_PLACEHOLDER, (_match, name: string) => plain(
      name === 'label' ? label : name === 'kind' ? target?.kind
        : name.startsWith('attrs.') ? target?.attrs?.[name.slice(6)] : params[name.slice(7)]))
    : `${intent.label} on ${target ? plain(label) : 'the whole scene'}${Object.keys(params).length ? `, with ${Object.entries(params).map(([key, value]) => `${key} ${plain(value)}`).join(', ')}` : ''}. This changes data at the source.`
  return text.slice(0, DEFAULT_LIMITS.maxTextLength)
}

export type TemplateVars = Record<string, string | number | boolean | undefined>

// Level 1 simple string expansion: every character outside RFC 3986's unreserved set is percent-encoded.
const encode = (value: string): string => encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())

export const expandTemplate = (template: string, vars: TemplateVars): string =>
  template.replace(TEMPLATE_EXPRESSION, (_match, name: string) => {
    const value = vars[name]
    return value === undefined ? '' : encode(String(value))
  })

export const templateOrigin = (template: string): string | undefined => template.match(TEMPLATE_ORIGIN)?.[0].toLowerCase()

// An expansion is safe when it stays on the template's literal origin.
export const expandsSafely = (template: string, vars: TemplateVars): string | undefined => {
  const expanded = expandTemplate(template, vars)
  const origin = templateOrigin(template)
  return origin && expanded.toLowerCase().startsWith(origin) && /^[/?#]|^$/.test(expanded.slice(origin.length)) ? expanded : undefined
}

// The variables a template may use, from what the viewer already holds.
export const templateVars = (entity: { id?: string, kind?: string, label?: string, source?: string, target?: string, attrs?: Record<string, unknown> }): TemplateVars => {
  const vars: TemplateVars = { id: entity.id, kind: entity.kind, label: entity.label, source: entity.source, target: entity.target }
  Object.entries(entity.attrs || {}).forEach(([key, value]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') { vars['attrs.' + key] = value }
  })
  return vars
}

/**
 * intentOf
 *
 * @description What contract 7 and earlier called an action, as the intent it is: the same id, target, condition,
 *              effect, link, parameters, result and confirmation. A `kind` in its match becomes the intent's `on`.
 */

export const intentOf = (action: LegacyAction): Intent => {
  const { kind, ...rest } = action.match ?? {}
  const match = typeof kind === 'string' ? rest : action.match
  return {
    intent: action.id, label: action.label, target: action.target, effect: action.effect,
    ...(action.description ? { description: action.description } : {}),
    ...(typeof kind === 'string' && action.target !== 'scene' ? { on: kind } : {}),
    ...(match && Object.keys(match).length && action.target !== 'scene' ? { match } : {}),
    ...(action.url ? { url: action.url } : {}),
    ...(action.params ? { params: action.params } : {}),
    ...(action.result ? { result: action.result } : {}),
    ...(action.confirm ? { confirm: action.confirm } : {}),
  }
}
