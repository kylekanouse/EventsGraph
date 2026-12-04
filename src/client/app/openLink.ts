import { OpenFeedRequest, OpenFeedRequestSchema } from '../../contract'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * openFromQuery
 *
 * @description `?open=<oracle>/<context>&p=<JSON>` names a context to show in the request menu with its form filled
 *              in. It is never opened from the link: the person reads the form and opens it. Parameters that are not
 *              a JSON object are left out, and the form's own check refuses any the context does not accept.
 */

export const openFromQuery = (search: string): OpenFeedRequest | undefined => {
  const query = new URLSearchParams(search)
  const named = query.get('open') ?? ''
  const slash = named.indexOf('/')
  if (slash < 1) { return undefined }
  let params: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(query.get('p') ?? '{}')
    if (isRecord(parsed)) { params = parsed }
  } catch { /* the form starts from its defaults */ }
  const request = OpenFeedRequestSchema.safeParse({ oracle: named.slice(0, slash), context: named.slice(slash + 1), params })
  return request.success ? request.data : undefined
}
