import { z } from 'zod'
import { ContextRequestSchema } from '../../contract'

export const GraphDataRequestSchema = ContextRequestSchema

export type ValidatedGraphDataRequest = z.infer<typeof GraphDataRequestSchema>
