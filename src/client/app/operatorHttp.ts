import type { Gap } from '../../contract'
import type { Answer, ConfigurationChanges, ControlListing, OperatorPort, TokenStore } from '../viewmodel/operator'

const BASE: string = '/api/operator/controls'

const GAPS: string = '/api/operator/gaps'

const REFRESH: string = '/api/operator/refresh'

const RELOAD: string = '/api/operator/reload'

const answer = async <T>(response: Response, read: (body: Record<string, unknown>) => T): Promise<Answer<T>> => {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok || body.ok === false) { return { ok: false, status: response.status, reason: typeof body.reason === 'string' ? body.reason : `the server answered ${response.status}` } }
  return { ok: true, value: read(body) }
}

const failed = (err: unknown): Answer<never> => ({ ok: false, status: 0, reason: (err as Error).message || 'the server could not be reached' })

export const operatorHttp: OperatorPort = {
  list: async (token) => {
    try {
      return await answer(await fetch(BASE, { headers: { authorization: `Bearer ${token}` } }), (body) => (body.controls ?? []) as ControlListing[])
    } catch (err) { return failed(err) }
  },
  run: async (token, oracle, context, control, params) => {
    try {
      const url = `${BASE}/${encodeURIComponent(oracle)}/${encodeURIComponent(context)}/${encodeURIComponent(control)}`
      return await answer(await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ params }) }), (body) => String(body.text ?? 'done'))
    } catch (err) { return failed(err) }
  },
  gaps: async (token) => {
    try {
      return await answer(await fetch(GAPS, { headers: { authorization: `Bearer ${token}` } }), (body) => (body.gaps ?? []) as Gap[])
    } catch (err) { return failed(err) }
  },
  refresh: async (token) => {
    try {
      return await answer(await fetch(REFRESH, { method: 'POST', headers: { authorization: `Bearer ${token}` } }), (body) => {
        const sources = (body.sources ?? {}) as { ready?: number, total?: number }
        return { ready: sources.ready ?? 0, total: sources.total ?? 0, gaps: (body.gaps ?? []) as Gap[] }
      })
    } catch (err) { return failed(err) }
  },
  reload: async (token) => {
    try {
      return await answer(await fetch(RELOAD, { method: 'POST', headers: { authorization: `Bearer ${token}` } }), (body) => {
        const sources = (body.sources ?? {}) as { ready?: number, total?: number }
        const changes = { added: [], removed: [], replaced: [], kept: [], ontology: false, ...(body.changes as Partial<ConfigurationChanges> | undefined) }
        return { changes, ready: sources.ready ?? 0, total: sources.total ?? 0, gaps: (body.gaps ?? []) as Gap[] }
      })
    } catch (err) { return failed(err) }
  },
}

const KEY: string = 'eventsgraph:operator'

// Session storage, so the token goes when the browser session ends; blocked storage keeps no token.
export const sessionTokens = (storage: () => Storage | undefined = () => window.sessionStorage): TokenStore => ({
  load: () => {
    try { return storage()?.getItem(KEY) ?? undefined } catch { return undefined }
  },
  save: (token) => {
    try {
      if (token) { storage()?.setItem(KEY, token) } else { storage()?.removeItem(KEY) }
    } catch { /* storage blocked: the operator signs in again */ }
  },
})
