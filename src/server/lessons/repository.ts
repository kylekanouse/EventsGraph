import fs from 'fs'
import { Lesson, LessonsFileSchema, Manifest, checkParams } from '../../contract'
import { logger } from '../platform/logger'
import builtin from '../sources/builtin/lessons.json'

export const DEFAULT_LESSONS_PATH: string = 'src/server/lessons.json'

export const builtinLessons = (): Lesson[] => LessonsFileSchema.parse(builtin).lessons

// A missing file means no operator lessons; an invalid one is reported and ignored rather than stopping the server,
// as the sources and ontology files are.
export const loadOperatorLessons = (path: string = process.env.EVENTSGRAPH_LESSONS_FILE || DEFAULT_LESSONS_PATH): Lesson[] => {
  if (!fs.existsSync(path)) { return [] }
  try {
    const result = LessonsFileSchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (result.success) { return result.data.lessons }
    logger.error({ path, issues: result.error.issues }, 'lessons: invalid file, its lessons are not offered')
  } catch (err) {
    logger.error({ path, err }, 'lessons: unreadable file, its lessons are not offered')
  }
  return []
}

// The operator's lesson replaces a built-in one with the same id; the rest keep their order, the operator's after.
export const mergeLessons = (base: ReadonlyArray<Lesson>, operator: ReadonlyArray<Lesson>): Lesson[] => {
  const byId = new Map(base.map((lesson) => [lesson.id, lesson]))
  operator.forEach((lesson) => byId.set(lesson.id, lesson))
  return [...byId.values()]
}

/**
 * Lessons
 *
 * @description The lessons viewers are offered: Events Graph's own, with the operator's merged over them by id.
 *              Served against the manifests viewers read, so a lesson whose context is not served, or whose params its
 *              schema refuses, is left out, with one log line each. Ids inside steps are checked by the viewer when
 *              the lesson opens.
 */

export class Lessons {

  private _reported: Set<string> = new Set()

  constructor(private _lessons: Lesson[]) {}

  private _leaveOut(lesson: Lesson, reason: string): false {
    const key = `${lesson.id}: ${reason}`
    if (!this._reported.has(key)) {
      this._reported.add(key)
      logger.warn({ lesson: lesson.id, oracle: lesson.context.oracle, context: lesson.context.context, reason }, 'lessons: lesson left out')
    }
    return false
  }

  served(manifests: ReadonlyArray<Manifest>): Lesson[] {
    return this._lessons.filter((lesson) => {
      const context = manifests.find((m) => m.oracle.id === lesson.context.oracle)?.contexts.find((c) => c.id === lesson.context.context)
      if (!context) { return this._leaveOut(lesson, 'no such context is served') }
      const params = checkParams(context.params, lesson.context.params ?? {})
      if (!params.ok) { return this._leaveOut(lesson, params.reason) }
      const declared = new Set((context.intents ?? []).map((intent) => intent.intent))
      const unknown = lesson.steps.flatMap((step) => (step.run ?? []).map((entry) => entry.intent)).find((intent) => !declared.has(intent))
      return unknown === undefined ? true : this._leaveOut(lesson, `its context declares no intent ${unknown}`)
    })
  }
}

export const loadLessons = (): Lessons => new Lessons(mergeLessons(builtinLessons(), loadOperatorLessons()))
