import { Lesson, LessonSchema } from '../../contract'

/**
 * fetchLessons
 *
 * @description The lessons the server offers. A server that does not serve them, or cannot be reached, offers none;
 *              lessons outside the schema are left out.
 */

export const fetchLessons = async (): Promise<Lesson[]> => {
  try {
    const response = await fetch('/api/lessons')
    if (!response.ok) { return [] }
    const body = await response.json() as { lessons?: unknown }
    return (Array.isArray(body.lessons) ? body.lessons : []).flatMap((lesson) => {
      const checked = LessonSchema.safeParse(lesson)
      return checked.success ? [checked.data] : []
    })
  } catch {
    return []
  }
}
