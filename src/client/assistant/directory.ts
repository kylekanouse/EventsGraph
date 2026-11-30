import type { CredentialStore, ModelPort, ProviderOption } from '../viewmodel/assistant/ports'
import OllamaModel, { OLLAMA_URL, listOllamaModels, showModel } from '../../models/ollama'
import OpenAiCompatibleModel, { listOpenAiModels } from '../../models/openaiCompatible'
import { Fetch } from '../../models/stream'

export const LM_STUDIO_URL: string = 'http://127.0.0.1:1234/v1/'

// The model the local-model measurements were made with; offered first when present.
export const PREFERRED_LOCAL: string[] = ['gemma4:26b', 'gemma4:12b']

const LOCAL = 'Nothing leaves this computer: your questions and the scene go only to'

export interface DirectoryOptions {
  ollamaUrl?: string
  lmStudioUrl?: string
  fetch?: Fetch
  // Models listed per provider at most; each is asked for its capabilities.
  maxModels?: number
}

const reachable = (err: unknown, what: string, url: string): string => `${what} is not running at ${url}, or does not allow this page (${(err as Error).message})`

const ollamaOptions = async (fetcher: Fetch, url: string, max: number): Promise<ProviderOption[]> => {
  let models: string[]
  try {
    models = await listOllamaModels(fetcher, url)
  } catch (err) {
    return [{ id: 'ollama', available: false, reason: reachable(err, 'Ollama', url), connection: { provider: 'ollama', providerLabel: 'Ollama', model: '', reach: 'device', disclosure: `${LOCAL} Ollama.` } }]
  }
  const ranked = [...models].sort((a, b) => {
    const rank = (model: string): number => { const at = PREFERRED_LOCAL.indexOf(model); return at < 0 ? PREFERRED_LOCAL.length : at }
    return rank(a) - rank(b) || a.localeCompare(b)
  }).slice(0, max)
  const options = await Promise.all(ranked.map(async (model): Promise<ProviderOption> => {
    const connection = { provider: 'ollama', providerLabel: 'Ollama', model, reach: 'device' as const, disclosure: `${LOCAL} Ollama, running ${model}.` }
    try {
      const shown = await showModel(fetcher, url, model)
      return shown.capabilities.includes('tools') ? { id: `ollama:${model}`, connection, available: true } : { id: `ollama:${model}`, connection, available: false, reason: `${model} does not declare tool support` }
    } catch (err) {
      return { id: `ollama:${model}`, connection, available: false, reason: (err as Error).message }
    }
  }))
  if (!options.length) { return [{ id: 'ollama', available: false, reason: 'Ollama is running but has no models; pull one, such as gemma4:26b', connection: { provider: 'ollama', providerLabel: 'Ollama', model: '', reach: 'device', disclosure: `${LOCAL} Ollama.` } }] }
  return options.sort((a, b) => Number(b.available) - Number(a.available))
}

const lmStudioOptions = async (fetcher: Fetch, url: string, max: number): Promise<ProviderOption[]> => {
  try {
    const models = (await listOpenAiModels(fetcher, url)).filter((model) => !/embed/i.test(model)).slice(0, max)
    return models.map((model) => ({ id: `lmstudio:${model}`, available: true, connection: { provider: 'lmstudio', providerLabel: 'LM Studio', model, reach: 'device', disclosure: `${LOCAL} LM Studio, running ${model}.` } }))
  } catch (err) {
    return [{ id: 'lmstudio', available: false, reason: reachable(err, 'LM Studio\'s server', url), connection: { provider: 'lmstudio', providerLabel: 'LM Studio', model: '', reach: 'device', disclosure: `${LOCAL} LM Studio.` } }]
  }
}

/**
 * ProviderDirectory
 *
 * @description Finds the models this viewer can use and builds a model port for the one chosen. Local providers are
 *              found by asking them; each answers only if it runs on this computer and allows this page.
 */

export default class ProviderDirectory {

  private _options: DirectoryOptions

  private _fetch: Fetch

  private _credentials: CredentialStore

  private _extra: Array<{ list(): Promise<ProviderOption[]>, port(option: ProviderOption): ModelPort | undefined }> = []

  constructor(credentials: CredentialStore, options: DirectoryOptions = {}) {
    this._options = options
    this._credentials = credentials
    this._fetch = options.fetch ?? ((...args) => fetch(...args))
  }

  get credentials(): CredentialStore { return this._credentials }

  // More providers, such as the server's model or cloud services, listed after the local ones.
  add(provider: { list(): Promise<ProviderOption[]>, port(option: ProviderOption): ModelPort | undefined }): ProviderDirectory {
    this._extra.push(provider)
    return this
  }

  async list(): Promise<ProviderOption[]> {
    const max = this._options.maxModels ?? 12
    const groups = await Promise.all([
      ollamaOptions(this._fetch, this._options.ollamaUrl ?? OLLAMA_URL, max),
      lmStudioOptions(this._fetch, this._options.lmStudioUrl ?? LM_STUDIO_URL, max),
      ...this._extra.map((provider) => provider.list().catch((): ProviderOption[] => [])),
    ])
    return groups.flat()
  }

  port(option: ProviderOption): ModelPort | undefined {
    if (!option.available) { return undefined }
    const { provider, model } = option.connection
    if (provider === 'ollama') { return new OllamaModel({ baseUrl: this._options.ollamaUrl ?? OLLAMA_URL, model, fetch: this._fetch }) }
    if (provider === 'lmstudio') { return new OpenAiCompatibleModel({ id: option.id, baseUrl: this._options.lmStudioUrl ?? LM_STUDIO_URL, model, fetch: this._fetch }) }
    for (const extra of this._extra) {
      const port = extra.port(option)
      if (port) { return port }
    }
    return undefined
  }
}
