import { FeaturedEntry, FeaturedEntrySchema } from '../../contract'
import { startupBody } from './bootstrap'

/**
 * fetchFeatured
 *
 * @description The contexts the server highlights, from what the page read as it started. A server that does not
 *              serve the list, or cannot be reached, highlights none; entries outside the schema are left out.
 */

export const fetchFeatured = async (): Promise<FeaturedEntry[]> => {
  try {
    const body = await startupBody() as { featured?: unknown }
    return (Array.isArray(body.featured) ? body.featured : []).flatMap((entry) => {
      const checked = FeaturedEntrySchema.safeParse(entry)
      return checked.success ? [checked.data] : []
    })
  } catch {
    return []
  }
}
