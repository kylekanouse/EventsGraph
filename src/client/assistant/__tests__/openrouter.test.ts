import { describe, it, expect } from 'vitest'
import { createHash } from 'crypto'
import { base64url, finishSignIn, signInUrl } from '../oauth'
import { listOpenRouterModels, openRouterConnection, openRouterProvider } from '../openrouter'
import { credentialStore } from '../credentials'

const memoryStorage = (): Storage => {
  const items = new Map<string, string>()
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v) }, removeItem: (k: string) => { items.delete(k) }, clear: () => items.clear(), key: () => null, get length() { return items.size } } as Storage
}

const fakeFetch = (respond: (url: string, init?: RequestInit) => Response) => {
  const sent: Array<{ url: string, init?: RequestInit }> = []
  return { sent, fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => { sent.push({ url: String(input), init }); return respond(String(input), init) }) as typeof fetch }
}

describe('OpenRouter sign-in', () => {

  it('sends the viewer to OpenRouter with an S256 challenge of a verifier kept for the session, and a limit', async () => {
    const storage = memoryStorage()
    const url = new URL(await signInUrl({ callback: 'http://localhost:3000/?x=1', limit: 5, remember: true, storage }))
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ callback_url: 'http://localhost:3000/?x=1', code_challenge_method: 'S256', key_label: 'Events Graph', limit: '5.00' })
    const pending = JSON.parse(storage.getItem('eventsgraph:assistant:openrouter-sign-in') as string)
    expect(url.searchParams.get('code_challenge')).toBe(base64url(createHash('sha256').update(pending.verifier).digest()))
    expect(url.searchParams.get('state')).toBe(pending.state)
    expect(url.toString()).not.toContain(pending.verifier)
  })

  it('exchanges the code it gets back for a key, once', async () => {
    const storage = memoryStorage()
    const state = new URL(await signInUrl({ callback: 'http://localhost/', remember: false, storage })).searchParams.get('state')
    const verifier = JSON.parse(storage.getItem('eventsgraph:assistant:openrouter-sign-in') as string).verifier
    const { fetcher, sent } = fakeFetch(() => Response.json({ key: 'sk-or-1' }))
    expect(await finishSignIn(`?code=abc&state=${state}`, storage, fetcher)).toEqual({ key: 'sk-or-1', remember: false })
    expect(sent[0].url).toBe('https://openrouter.ai/api/v1/auth/keys')
    expect(JSON.parse(sent[0].init?.body as string)).toEqual({ code: 'abc', code_verifier: verifier, code_challenge_method: 'S256' })
    expect(await finishSignIn(`?code=abc&state=${state}`, storage, fetcher)).toBeUndefined()
  })

  it('refuses a code that comes back with another state, and ignores a page load that is not a sign-in', async () => {
    const storage = memoryStorage()
    await signInUrl({ callback: 'http://localhost/', remember: false, storage })
    const { fetcher, sent } = fakeFetch(() => Response.json({ key: 'k' }))
    expect(await finishSignIn('?view=map', storage, fetcher)).toBeUndefined()
    await expect(finishSignIn('?code=abc&state=forged', storage, fetcher)).rejects.toThrow(/did not come back/)
    expect(sent).toEqual([])
  })
})

describe('the OpenRouter provider', () => {

  it('lists only models that take tools', async () => {
    const { fetcher } = fakeFetch(() => Response.json({ data: [
      { id: 'b/model', name: 'B', supported_parameters: ['tools', 'temperature'] },
      { id: 'a/model', name: 'A', supported_parameters: ['tools'] },
      { id: 'c/model', name: 'C', supported_parameters: ['temperature'] },
    ] }))
    expect(await listOpenRouterModels(fetcher)).toEqual([{ id: 'a/model', name: 'A' }, { id: 'b/model', name: 'B' }])
  })

  it('offers the model chosen last while a key is held, and calls OpenRouter with the key and attribution', async () => {
    const credentials = credentialStore(() => undefined)
    const { fetcher, sent } = fakeFetch(() => new Response('data: [DONE]\n\n'))
    const provider = openRouterProvider(credentials, () => 'openrouter:a/model', () => 'http://localhost:3000', fetcher)
    expect(await provider.list()).toEqual([])
    credentials.set('openrouter', 'sk-or-1', false)
    const [option] = await provider.list()
    expect(option).toMatchObject({ id: 'openrouter:a/model', connection: { reach: 'cloud', model: 'a/model' } })
    const port = provider.port(option)
    for await (const event of port!.stream({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [], options: { thinking: false, maxTokens: 10 } }, new AbortController().signal)) { void event }
    expect(sent[0].url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(sent[0].init?.headers).toMatchObject({ Authorization: 'Bearer sk-or-1', 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'Events Graph' })
    expect(openRouterConnection('m').disclosure).toContain('data you added yourself')
  })
})
