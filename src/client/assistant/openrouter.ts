import OpenAiCompatibleModel from '../../models/openaiCompatible'
import { Fetch, failure } from '../../models/stream'
import type { Connection, CredentialStore, ModelPort, ProviderOption } from '../viewmodel/assistant/ports'

export const OPENROUTER_API: string = 'https://openrouter.ai/api/v1/'

export const OPENROUTER: string = 'openrouter'

export interface CloudModel {
  id: string
  name: string
}

export const openRouterConnection = (model: string): Connection => ({
  provider: OPENROUTER,
  providerLabel: 'OpenRouter',
  model,
  reach: 'cloud',
  disclosure: `Your questions and the scene, including data you added yourself, go to OpenRouter and on to the company that serves ${model}. Your key stays in this browser.`,
})

// Models OpenRouter lists as taking tools; the list is public, so no key is needed to read it.
export const listOpenRouterModels = async (fetcher: Fetch): Promise<CloudModel[]> => {
  const response = await fetcher(`${OPENROUTER_API}models`)
  if (!response.ok) { throw new Error(`OpenRouter's model list did not load (${await failure(response)})`) }
  const body = await response.json() as { data?: Array<{ id?: string, name?: string, supported_parameters?: string[] }> }
  return (body.data ?? [])
    .filter((model) => model.id && model.supported_parameters?.includes('tools'))
    .map((model) => ({ id: model.id as string, name: model.name || (model.id as string) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * openRouterProvider
 *
 * @description OpenRouter with the viewer's own key: the model they chose last is offered again while the key is
 *              held, and calls go from the browser straight to OpenRouter with OpenRouter's attribution headers.
 */

export const openRouterProvider = (credentials: CredentialStore, remembered: () => string | undefined, origin: () => string, fetcher?: Fetch) => ({
  list: async (): Promise<ProviderOption[]> => {
    const id = remembered()
    if (!id?.startsWith(`${OPENROUTER}:`) || !credentials.get(OPENROUTER)) { return [] }
    const model = id.slice(OPENROUTER.length + 1)
    return [{ id, available: true, connection: openRouterConnection(model) }]
  },
  port: (option: ProviderOption): ModelPort | undefined => option.connection.provider !== OPENROUTER ? undefined : new OpenAiCompatibleModel({
    id: option.id,
    baseUrl: OPENROUTER_API,
    model: option.connection.model,
    credential: () => credentials.get(OPENROUTER),
    headers: { 'HTTP-Referer': origin(), 'X-Title': 'Events Graph' },
    fetch: fetcher,
  }),
})
