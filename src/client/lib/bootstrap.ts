import { getJson } from './server'

let started: Promise<Record<string, unknown>> | undefined

/**
 * startupBody
 *
 * @description The page's one read as it starts: what /api/oracles, /api/featured and /api/lessons give, in one body,
 *              read once and shared by everything that starts with the page. Later re-reads go to their own routes.
 */

export const startupBody = (): Promise<Record<string, unknown>> => {
  started ??= getJson('/api/bootstrap') as Promise<Record<string, unknown>>
  return started
}

export const forgetStartup = (): void => { started = undefined }
