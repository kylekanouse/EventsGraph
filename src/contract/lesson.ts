import { z } from './zod'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

const Scalar = z.union([z.string().max(200), z.number().finite(), z.boolean()])

export const MAX_LESSONS: number = 100

export const MAX_LESSON_STEPS: number = 50

export const DEFAULT_WAIT_MS: number = 60000

// Holds the step, and the way to the next, until the scene holds at least or at most so many nodes of a kind. A run
// that ends with none of a kind left, or one that has made so many, is named this way, by what it leaves in the scene.
export const LessonWaitSchema = z.object({
  kind: Key,
  atLeast: z.number().int().min(0).max(1000000).optional(),
  atMost: z.number().int().min(0).max(1000000).optional(),
  timeoutMs: z.number().int().min(1000).max(600000).optional(),
}).strict().refine((wait) => (wait.atLeast === undefined) !== (wait.atMost === undefined), { message: 'a wait names atLeast or atMost' })

// The learner places a value along one axis of a flat view before the step's intents run; after they run (and any
// wait), the answer node's value on that axis is compared with it, in the axis's own units.
export const LessonPredictionSchema = z.object({
  prompt: z.string().min(1).max(500),
  axis: z.enum(['x', 'y', 'z', 'radius', 'angle']),
  answer: z.string().min(1).max(256),
  tolerance: z.number().positive().finite(),
}).strict()

// What entering a step applies, in order: the view, the layers, the focus, then each intent it runs. Its text is
// complete without the picture.
export const LessonStepSchema = z.object({
  title: Label,
  text: z.string().min(1).max(2000),
  view: Key.optional(),
  layers: z.object({ show: z.array(Key).max(50).optional(), hide: z.array(Key).max(50).optional(), solo: Key.optional() }).strict().optional(),
  // A node id.
  focus: z.string().min(1).max(256).optional(),
  // Intents the context declares, on the scene or, with `on: 'focus'`, on the focused node.
  run: z.array(z.object({ intent: Key, on: z.enum(['scene', 'focus']).optional(), params: z.record(Key, Scalar).optional() }).strict()).max(5).optional(),
  // Applied after the intents run.
  waitFor: LessonWaitSchema.optional(),
  predict: LessonPredictionSchema.optional(),
}).strict()

// Viewer protocol content the operator writes, outside the graph contract: an older server answers its route with
// 404, and the viewer then offers no lessons.
export const LessonSchema = z.object({
  id: Key,
  title: Label,
  summary: z.string().max(500).optional(),
  context: z.object({ oracle: Key, context: Key, params: z.record(Key, Scalar).optional() }).strict(),
  steps: z.array(LessonStepSchema).min(1).max(MAX_LESSON_STEPS),
}).strict()

export const LessonsFileSchema = z.object({ lessons: z.array(LessonSchema).max(MAX_LESSONS) }).strict()

export type LessonStep = z.infer<typeof LessonStepSchema>
export type LessonWait = z.infer<typeof LessonWaitSchema>
export type LessonPrediction = z.infer<typeof LessonPredictionSchema>
export type Lesson = z.infer<typeof LessonSchema>
export type LessonsFile = z.infer<typeof LessonsFileSchema>
