export type Directives = Record<string, string[] | null>

// What viewers' pages fetch besides this server: sources they add themselves, models on their own computer, and the
// cloud model services they may sign in to.
export const DEFAULT_CONNECT: string[] = [
  "'self'", 'https:', 'wss:', 'http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*',
]

/**
 * contentSecurityPolicy
 *
 * @description The page may run only its own scripts and workers, so injected markup cannot run code that reads a
 *              viewer's model credential. Fetches stay open by default because viewers add their own sources by URL;
 *              EVENTSGRAPH_CSP_CONNECT_SRC (space-separated) narrows them, and EVENTSGRAPH_CSP=off turns the policy off.
 */

export const contentSecurityPolicy = (env: NodeJS.ProcessEnv = process.env): { directives: Directives } | false => {
  if (env.EVENTSGRAPH_CSP?.trim().toLowerCase() === 'off') { return false }
  const connect = env.EVENTSGRAPH_CSP_CONNECT_SRC?.trim() ? env.EVENTSGRAPH_CSP_CONNECT_SRC.trim().split(/\s+/) : DEFAULT_CONNECT
  return {
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'worker-src': ["'self'", 'blob:'],
      // MUI and A-Frame add style elements at runtime.
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'media-src': ["'self'", 'data:', 'blob:', 'https:'],
      'font-src': ["'self'", 'data:', 'https:'],
      'connect-src': connect,
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'self'"],
      // Would rewrite requests to models on the viewer's own computer to https, which they do not serve.
      'upgrade-insecure-requests': null,
    },
  }
}
