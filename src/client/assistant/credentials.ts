import type { CredentialStore } from '../viewmodel/assistant/ports'

const KEY = (provider: string): string => `eventsgraph:assistant:credential:${provider}`

const session = (): Storage | undefined => {
  try { return window.sessionStorage } catch { return undefined }
}

/**
 * credentialStore
 *
 * @description Where a viewer's credentials are kept: in memory, and in the browser session only when the viewer asks
 *              for that. Never in localStorage, never in the trace, logs or bundle.
 */

export const credentialStore = (storage: () => Storage | undefined = session): CredentialStore => {
  const memory = new Map<string, string>()
  return {
    get: (provider) => {
      const held = memory.get(provider)
      if (held) { return held }
      try { return storage()?.getItem(KEY(provider)) ?? undefined } catch { return undefined }
    },
    set: (provider, credential, remember) => {
      memory.set(provider, credential)
      try {
        if (remember) { storage()?.setItem(KEY(provider), credential) } else { storage()?.removeItem(KEY(provider)) }
      } catch { /* storage unavailable: memory only */ }
    },
    clear: (provider) => {
      memory.delete(provider)
      try { storage()?.removeItem(KEY(provider)) } catch { /* storage unavailable */ }
    },
  }
}
