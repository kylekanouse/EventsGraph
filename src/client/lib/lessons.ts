import { Lesson, LessonSchema } from '../../contract'
import { startupBody } from './bootstrap'

/**
 * fetchLessons
 *
 * @description The lessons the server offers, from what the page read as it started. A server that does not serve
 *              them, or cannot be reached, offers none; lessons outside the schema are left out.
 */

export const fetchLessons = async (): Promise<Lesson[]> => {
  try {
    const body = await startupBody() as { lessons?: unknown }
    return (Array.isArray(body.lessons) ? body.lessons : []).flatMap((lesson) => {
      const checked = LessonSchema.safeParse(lesson)
      return checked.success ? [checked.data] : []
    })
  } catch {
    return []
  }
}
