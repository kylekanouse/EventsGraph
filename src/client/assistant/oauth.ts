import { Fetch, failure } from '../../models/stream'

export const OPENROUTER_AUTH: string = 'https://openrouter.ai/auth'

export const OPENROUTER_KEYS: string = 'https://openrouter.ai/api/v1/auth/keys'

const PENDING = 'eventsgraph:assistant:openrouter-sign-in'

export const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const challengeOf = async (verifier: string): Promise<string> =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

const random = (size: number): Uint8Array => crypto.getRandomValues(new Uint8Array(size))

export interface SignInStart {
  callback: string
  // US dollars the minted key may spend; the viewer can still change it on OpenRouter's page.
  limit?: number
  remember: boolean
  storage: Storage
}

/**
 * signInUrl
 *
 * @description OpenRouter's PKCE sign-in: a fresh verifier and state, kept in the browser session until the viewer
 *              comes back, and the URL to send them to. The key OpenRouter mints is the viewer's, with their limit.
 */

export const signInUrl = async ({ callback, limit, remember, storage }: SignInStart): Promise<string> => {
  const verifier = base64url(random(32)), state = base64url(random(16))
  storage.setItem(PENDING, JSON.stringify({ verifier, state, remember }))
  const url = new URL(OPENROUTER_AUTH)
  url.searchParams.set('callback_url', callback)
  url.searchParams.set('code_challenge', await challengeOf(verifier))
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('key_label', 'Events Graph')
  url.searchParams.set('state', state)
  if (limit !== undefined && limit > 0) { url.searchParams.set('limit', limit.toFixed(2)) }
  return url.toString()
}

// The key for a code OpenRouter sent back, or undefined when this page load is not a sign-in's return.
export const finishSignIn = async (search: string, storage: Storage, fetcher: Fetch): Promise<{ key: string, remember: boolean } | undefined> => {
  const params = new URLSearchParams(search)
  const code = params.get('code')
  const raw = storage.getItem(PENDING)
  if (!code || !raw) { return undefined }
  storage.removeItem(PENDING)
  const pending = JSON.parse(raw) as { verifier: string, state: string, remember: boolean }
  if (params.get('state') !== pending.state) { throw new Error('the sign-in did not come back from the request this page made; sign in again') }
  const response = await fetcher(OPENROUTER_KEYS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: pending.verifier, code_challenge_method: 'S256' }),
  })
  if (!response.ok) { throw new Error(`OpenRouter did not give a key (${await failure(response)})`) }
  const { key } = await response.json() as { key?: unknown }
  if (typeof key !== 'string' || !key) { throw new Error('OpenRouter answered without a key') }
  return { key, remember: pending.remember }
}
