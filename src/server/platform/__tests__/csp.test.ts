import { describe, it, expect } from 'vitest'
import { DEFAULT_CONNECT, contentSecurityPolicy } from '../csp'

describe('the content security policy', () => {

  it('runs only the page\'s own scripts, with no eval and no inline scripts', () => {
    const policy = contentSecurityPolicy({})
    expect(policy && policy.directives['script-src']).toEqual(["'self'"])
    expect(policy && policy.directives['object-src']).toEqual(["'none'"])
    expect(policy && policy.directives['upgrade-insecure-requests']).toBeNull()
  })

  it('lets pages fetch local models and the sources viewers add, unless the operator narrows it', () => {
    expect(contentSecurityPolicy({}) && (contentSecurityPolicy({}) as { directives: Record<string, string[] | null> }).directives['connect-src']).toEqual(DEFAULT_CONNECT)
    const narrowed = contentSecurityPolicy({ EVENTSGRAPH_CSP_CONNECT_SRC: "'self' http://127.0.0.1:11434" })
    expect(narrowed && narrowed.directives['connect-src']).toEqual(["'self'", 'http://127.0.0.1:11434'])
  })

  it('can be turned off', () => {
    expect(contentSecurityPolicy({ EVENTSGRAPH_CSP: 'off' })).toBe(false)
  })
})
