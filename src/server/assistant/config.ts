export interface ModelProxyConfig {
  url: string
  model: string
  api: 'ollama' | 'openai'
  // The operator's own credential for a cloud endpoint; viewers never send one.
  key?: string
  maxOutputTokens: number
}

const MAX_OUTPUT_TOKENS: number = 4000

/**
 * proxyConfig
 *
 * @description The model proxy's settings from EVENTSGRAPH_ASSISTANT_*; without a URL and a model the proxy is off.
 */

export const proxyConfig = (env: NodeJS.ProcessEnv = process.env): ModelProxyConfig | undefined => {
  const url = env.EVENTSGRAPH_ASSISTANT_MODEL_URL?.trim()
  const model = env.EVENTSGRAPH_ASSISTANT_MODEL?.trim()
  if (!url || !model) { return undefined }
  if (!/^https?:\/\/[^\s]+$/i.test(url)) { throw new Error('EVENTSGRAPH_ASSISTANT_MODEL_URL must be an http or https URL') }
  const api = env.EVENTSGRAPH_ASSISTANT_API?.trim() || 'ollama'
  if (api !== 'ollama' && api !== 'openai') { throw new Error('EVENTSGRAPH_ASSISTANT_API must be ollama or openai') }
  const max = Number(env.EVENTSGRAPH_ASSISTANT_MAX_OUTPUT_TOKENS || MAX_OUTPUT_TOKENS)
  if (!Number.isInteger(max) || max < 1 || max > 32000) { throw new Error('EVENTSGRAPH_ASSISTANT_MAX_OUTPUT_TOKENS must be a whole number from 1 to 32000') }
  return { url: url.replace(/\/$/, ''), model, api, ...(env.EVENTSGRAPH_ASSISTANT_KEY ? { key: env.EVENTSGRAPH_ASSISTANT_KEY } : {}), maxOutputTokens: max }
}
