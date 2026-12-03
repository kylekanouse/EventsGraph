import { CONTRACT_VERSION, EncodingProfile, FieldDescriptor, Manifest, ManifestContext, NodeKind, SourceContext, SourceManifest, describeField, intentOf, meaningOf } from '../../contract'

export interface Dropped {
  context: string
  channel: string
  count: number
  instead: string
}

type Rules = Array<Record<string, unknown>>

// Every channel an encoding profile could set, by the rule list it sits in.
export const PROFILE_CHANNELS: Record<keyof EncodingProfile, string[]> = {
  nodes: ['size', 'color', 'charge', 'emphasis', 'icon'],
  links: ['color', 'distance', 'width'],
  activities: ['particle', 'pulse', 'sound'],
}

// What says, in the current contract, what each channel said (spec §4.6; colour §11; sound §5.4; form §4, §5).
export const SUCCESSORS: Record<string, string> = {
  'nodes.size': 'a magnitude on the node kind, one field per kind',
  'nodes.color': 'an identity slot on the entity type, or fill from a nominal property; nativeColours for things known by colour',
  'nodes.charge': 'layout.charge on the entity type in the ontology',
  'nodes.emphasis': 'a health field or a magnitude: the nodes most at risk or largest keep their labels',
  'nodes.icon': 'the node\'s own icon field',
  'links.color': 'an identity slot on the relation type',
  'links.distance': 'closeness on the relation type, or layout.distance in the ontology',
  'links.width': 'nothing yet: link width is not drawn',
  'activities.particle': 'outcome, salience and magnitude on the activity kind',
  'activities.pulse': 'salience on the activity kind: notable and major activities pulse',
  'activities.sound': 'outcome, salience and direction on the activity kind; cues come from the sound lexicon',
}

// A size rule for one kind alone, from one field, says which field is that kind's measure.
const kindMeasure = (rule: Record<string, unknown>): { kind: string, magnitude: NonNullable<NodeKind['magnitude']> } | undefined => {
  const match = rule.match as Record<string, unknown> | undefined, size = rule.size as { from?: string, scale?: 'linear' | 'sqrt' | 'log', domain?: [number, number] } | number | undefined
  if (!match || Object.keys(match).length !== 1 || typeof match.kind !== 'string' || !size || typeof size === 'number' || !size.from?.startsWith('attrs.')) { return undefined }
  return { kind: match.kind, magnitude: { from: size.from.slice(6), ...(size.scale ? { scale: size.scale } : {}), ...(size.domain ? { domain: size.domain } : {}) } }
}

// Whether the context already says what the kind measures itself by, so a profile's size rule adds nothing.
const measured = (context: SourceContext, kind: string, nodeFields: FieldDescriptor[]): boolean => {
  const declared = context.kinds?.node?.find((k) => k.kind === kind)
  if (declared?.magnitude) { return true }
  const own = declared?.fields ? nodeFields.filter((field) => declared.fields?.includes(field.key)) : nodeFields
  return own.some((field) => meaningOf(field) === 'magnitude')
}

const upgradeContext = (source: SourceContext): { context: ManifestContext, dropped: Dropped[] } => {
  const { actions, ...unprofiled } = source
  const context: SourceContext = actions?.length ? { ...unprofiled, intents: actions.map(intentOf) } : unprofiled
  const { encoding, ...rest } = context
  if (!encoding) { return { context: rest, dropped: [] } }
  const nodeFields = (context.fields?.node ?? []).map(describeField)
  const sizeRules = (encoding.nodes ?? []).filter((rule) => rule.size !== undefined)
  const measures = new Map<string, NonNullable<NodeKind['magnitude']>>()
  sizeRules.forEach((rule) => {
    const found = kindMeasure(rule as Record<string, unknown>)
    if (found && sizeRules.filter((other) => (other.match as Record<string, unknown> | undefined)?.kind === found.kind).length === 1 && !measured(context, found.kind, nodeFields)) { measures.set(found.kind, found.magnitude) }
  })
  const translated = new Set<unknown>(sizeRules.filter((rule) => measures.has(kindMeasure(rule as Record<string, unknown>)?.kind ?? '')))
  const dropped = (Object.keys(PROFILE_CHANNELS) as Array<keyof EncodingProfile>).flatMap((list) => PROFILE_CHANNELS[list].flatMap((channel): Dropped[] => {
    const count = ((encoding[list] ?? []) as Rules).filter((rule) => rule[channel] !== undefined && !(channel === 'size' && translated.has(rule))).length
    return count ? [{ context: context.id, channel: `${list}.${channel}`, count, instead: SUCCESSORS[`${list}.${channel}`] }] : []
  }))
  const kinds = context.kinds?.node ?? []
  const nodeKinds = [
    ...kinds.map((kind) => measures.has(kind.kind) ? { ...kind, magnitude: measures.get(kind.kind) } : kind),
    ...[...measures].filter(([kind]) => !kinds.some((k) => k.kind === kind)).map(([kind, magnitude]): NodeKind => ({ kind, magnitude })),
  ]
  return {
    context: { ...rest, ...(nodeKinds.length ? { kinds: { ...context.kinds, node: nodeKinds } } : {}) },
    dropped,
  }
}

/**
 * upgradeManifest
 *
 * @description An older manifest in the current contract's terms: the anticorruption layer at the port. Its
 *              actions become the intents they are (contract 8). Contract 7 reads no encoding profile: a size rule
 *              that sizes one kind from one field becomes that kind's magnitude, with its scale and domain; every
 *              other channel a profile set is dropped and reported, with how many rules set it, so the operator can
 *              see what a source lost (colour §11, sound §5.4).
 */

export const upgradeManifest = (source: SourceManifest): { manifest: Manifest, dropped: Dropped[] } => {
  const upgraded = source.contexts.map(upgradeContext)
  return {
    manifest: { ...source, contractVersion: CONTRACT_VERSION, contexts: upgraded.map((entry) => entry.context) },
    dropped: upgraded.flatMap((entry) => entry.dropped),
  }
}
