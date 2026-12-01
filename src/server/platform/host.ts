export const DEFAULT_HOST: string = '127.0.0.1'

const LOOPBACK: RegExp = /^(localhost|::1|127(\.\d{1,3}){3})$/

/**
 * listenHost
 *
 * @description The address the viewer server binds: loopback unless the operator names another with EVENTSGRAPH_HOST.
 */

export const listenHost = (env: NodeJS.ProcessEnv = process.env): { host: string, loopback: boolean } => {
  const host = env.EVENTSGRAPH_HOST?.trim() || DEFAULT_HOST
  return { host, loopback: LOOPBACK.test(host) }
}
