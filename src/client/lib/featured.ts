import { FeaturedEntry, FeaturedEntrySchema } from '../../contract'

/**
 * fetchFeatured
 *
 * @description The contexts the server highlights. A server that does not serve the list, or cannot be reached,
 *              highlights none; entries outside the schema are left out.
 */

export const fetchFeatured = async (): Promise<FeaturedEntry[]> => {
  try {
    const response = await fetch('/api/featured')
    if (!response.ok) { return [] }
    const body = await response.json() as { featured?: unknown }
    return (Array.isArray(body.featured) ? body.featured : []).flatMap((entry) => {
      const checked = FeaturedEntrySchema.safeParse(entry)
      return checked.success ? [checked.data] : []
    })
  } catch {
    return []
  }
}
