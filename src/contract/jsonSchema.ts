import { z } from './zod'
import { CONTRACT_VERSION, SourceMessageSchema } from './schemas'
import { SourceManifestSchema } from './manifest'
import { ActionResultSchema, DetailsDocumentSchema, SourceIntentRequestSchema } from './actions'

const PUBLISHED: Record<string, { title: string, schema: z.ZodType }> = {
  manifest: { title: 'Manifest a source serves at GET /eventsgraph/v2/manifest', schema: SourceManifestSchema },
  'source-message': { title: 'Message a source sends on a feed, as a query answer or an SSE event', schema: SourceMessageSchema },
  'intent-request': { title: 'Body Events Graph posts to /eventsgraph/v2/contexts/{context}/actions/{intent}', schema: SourceIntentRequestSchema },
  'intent-result': { title: 'Answer a source gives to an intent request', schema: ActionResultSchema },
  'details-document': { title: 'Details document, the answer to a read whose result is details', schema: DetailsDocumentSchema },
}

export const CONTRACT_SCHEMA_PATH: string = `contract/v${CONTRACT_VERSION}`

/**
 * contractSchemas
 *
 * @description The port contract a source must meet, as JSON Schema files by name. Built from the contract's own
 *              schemas with what a source may send (defaults optional). Rules across fields, such as which contract
 *              version may declare intents, are not expressible here, so each file says so.
 */

export const contractSchemas = (): Record<string, object> => Object.fromEntries(Object.entries(PUBLISHED).map(([name, { title, schema }]) => {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'throw' })
  return [`${name}.schema.json`, {
    $schema: json.$schema,
    $id: `/${CONTRACT_SCHEMA_PATH}/${name}.schema.json`,
    title: `Events Graph contract ${CONTRACT_VERSION}: ${title}`,
    $comment: 'Cross-field rules are not expressible here; run npm run check-source -- <baseUrl> for the full check.',
    ...json,
  }]
}))
