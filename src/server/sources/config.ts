import fs from 'fs'
import { z } from 'zod'
import { logger } from '../lib/logger'

const Keys = z.array(z.string().min(1).max(100)).max(100)

// Events Graph calls only the base URLs listed here, never one a browser supplies.
export const RemoteSourceConfigSchema = z.object({
  id: z.string().min(1).max(100).regex(/^[a-z0-9][a-z0-9._-]*$/, 'lowercase letters, digits, dot, dash or underscore'),
  adapter: z.literal('http-sse'),
  baseUrl: z.string().url().refine((url) => /^https?:\/\//.test(url), 'http or https'),
  label: z.string().max(200).optional(),
  authTokenEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/).optional(),
  timeoutMs: z.number().int().positive().max(120000).default(10000),
  idleTimeoutMs: z.number().int().positive().max(600000).default(45000),
  maxMessageBytes: z.number().int().positive().max(16 * 1024 * 1024).default(1024 * 1024),
  maxMessagesPerSecond: z.number().positive().max(10000).default(200),
  maxReconnects: z.number().int().nonnegative().max(100).default(5),
  // attrs keys that may reach the browser; every other attrs key is dropped. None by default.
  fieldPolicy: z.object({ node: Keys.optional(), link: Keys.optional(), activity: Keys.optional() }).strict().default({}),
}).strict()

export const SourcesConfigSchema = z.object({
  oracles: z.array(RemoteSourceConfigSchema).max(100).default([]),
}).strict()

export type RemoteSourceConfig = z.infer<typeof RemoteSourceConfigSchema>
export type SourcesConfig = z.infer<typeof SourcesConfigSchema>

export const DEFAULT_SOURCES_PATH: string = 'src/server/sources.json'

// A missing file means no remote sources; an invalid one is reported and ignored rather than stopping the server.
export const loadSourcesConfig = (path: string = process.env.EVENTSGRAPH_SOURCES_FILE || DEFAULT_SOURCES_PATH): SourcesConfig => {

  if (!fs.existsSync(path)) { return { oracles: [] } }

  try {
    const result = SourcesConfigSchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (result.success) { return result.data }
    logger.error({ path, issues: result.error.issues }, 'sources: invalid configuration, no remote sources loaded')
  } catch (err) {
    logger.error({ path, err }, 'sources: unreadable configuration, no remote sources loaded')
  }

  return { oracles: [] }
}
