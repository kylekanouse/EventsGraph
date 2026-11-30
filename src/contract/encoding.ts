import { z } from './zod'

// A profile comes from a source, so the URLs it names are kept to this app's own paths: a source cannot make
// the browser fetch from elsewhere.
export const LocalUrlSchema = z.string().max(500).regex(/^(?!\/\/)\.{0,2}\/[^:\\]*$/, 'a relative or root-relative path')

const LocalUrl = LocalUrlSchema

const Color = z.string().min(1).max(64)

const Range = z.tuple([z.number().finite(), z.number().finite()])

// Maps the value at `from` (a field such as `val`, `magnitude` or `attrs.weight`) from `domain` onto `range`.
export const ValueMappingSchema = z.object({
  from: z.string().min(1).max(100),
  scale: z.enum(['linear', 'sqrt', 'log']).optional(),
  domain: Range.optional(),
  range: Range,
}).strict()

const NumberChannel = z.union([z.number().finite(), ValueMappingSchema])

const ColorChannel = z.union([
  Color,
  // labels: what each mapped value means, for the legend.
  z.object({ from: z.string().min(1).max(100), map: z.record(z.string().max(100), Color), default: Color.optional(), labels: z.record(z.string().max(100), z.string().min(1).max(100)).optional() }).strict(),
])

// Every key must equal the entity's value: `kind`, `group`, or `attrs.<key>`.
export const MatchSchema = z.record(z.string().max(100), z.union([z.string().max(200), z.number(), z.boolean()]))

const Match = MatchSchema

export const NodeRuleSchema = z.object({
  match: Match.optional(),
  size: NumberChannel.optional(),
  color: ColorChannel.optional(),
  charge: NumberChannel.optional(),
  // Label priority: the most emphasised nodes keep their labels when the budget runs out.
  emphasis: NumberChannel.optional(),
  icon: LocalUrl.optional(),
}).strict()

export const LinkRuleSchema = z.object({
  match: Match.optional(),
  color: ColorChannel.optional(),
  distance: NumberChannel.optional(),
  width: NumberChannel.optional(),
}).strict()

export const ActivityRuleSchema = z.object({
  match: Match.optional(),
  particle: z.object({
    color: Color.optional(),
    width: z.number().positive().max(100).optional(),
    // Fraction of the link travelled per frame at 60 frames per second.
    speed: NumberChannel.optional(),
  }).strict().optional(),
  pulse: z.object({
    color: Color.optional(),
    scale: z.number().positive().max(20).optional(),
    decayMs: z.number().positive().max(60000).optional(),
  }).strict().optional(),
  sound: z.object({
    url: LocalUrl,
    volume: NumberChannel.optional(),
  }).strict().optional(),
}).strict()

export const EncodingProfileSchema = z.object({
  nodes: z.array(NodeRuleSchema).max(200).optional(),
  links: z.array(LinkRuleSchema).max(200).optional(),
  activities: z.array(ActivityRuleSchema).max(200).optional(),
}).strict()

export type ValueMapping = z.infer<typeof ValueMappingSchema>
export type NodeRule = z.infer<typeof NodeRuleSchema>
export type LinkRule = z.infer<typeof LinkRuleSchema>
export type ActivityRule = z.infer<typeof ActivityRuleSchema>
export type EncodingProfile = z.infer<typeof EncodingProfileSchema>
