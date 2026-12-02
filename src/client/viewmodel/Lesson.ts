import { DEFAULT_WAIT_MS, DetailsDocument, Lesson, LessonWait, OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import type { ActionOutcome } from './actions'
import { EntityRef } from './refs'
import type { CommandAnswer, LayerChange, SceneCommands } from './sceneCommands'
import { Store, createStore } from './store'
import { PredictionResult, PredictionTerms, checkPrediction } from './Prediction'

export interface LessonPorts {
  // Resolves once the lesson's context is open and its first graph is drawn.
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  commands: Pick<SceneCommands, 'chooseView' | 'focus' | 'resolveNode' | 'home'> & { setLayers(change: LayerChange): CommandAnswer }
  runIntent(intent: string, target: 'scene' | EntityRef, params: Record<string, unknown>): Promise<ActionOutcome>
  // How many nodes of a kind the scene holds, and the kind's name in text.
  count(kind: string): number
  kindLabel(kind: string): string
  now(): number
  sleep(ms: number): Promise<void>
  // A node's value on one axis of the current view, in the axis's units, and the checked prediction, to show.
  valueOf(node: string, axis: string): number | undefined
  // The prediction and the answer in the learner's terms, when the view and the scene give them.
  describe(axis: string, predicted: number, answer: number, tolerance: number, answerNode: string): PredictionTerms | undefined
  clearSelection(): void
  showPrediction(result: PredictionResult | undefined, node?: string): void
}

export const WAIT_POLL_MS: number = 250

export interface LessonState {
  offered: Lesson[]
  lesson?: Lesson
  index: number
  phase: 'idle' | 'opening' | 'entering' | 'predicting' | 'waiting' | 'ready' | 'failed'
  reason?: string
  // Why the way to the next step is held, while a step waits.
  waiting?: string
  // What a step names that the scene does not have, or could not do; the rest of the step still applied.
  problems: Record<number, string[]>
  // What the step's intents answered.
  notes: Record<number, string[]>
  details: Record<number, DetailsDocument | undefined>
  // While predicting, the axis the learner places a value on; after, how close it came.
  predicting?: { prompt: string, axis: string }
  predictions: Record<number, PredictionResult | undefined>
}

const IDLE: LessonState = { offered: [], index: 0, phase: 'idle', problems: {}, notes: {}, details: {}, predictions: {} }

/**
 * LessonRunner
 *
 * @description Walks a lesson's steps over its context, driving the scene through the same commands the assistant
 *              uses. Entering a step applies its view, its layers, its focus, then each intent it runs, in that
 *              order; whatever the scene lacks is recorded as a problem of that step and never guessed at.
 */

export default class LessonRunner {

  readonly store: Store<LessonState> = createStore<LessonState>(IDLE)

  private _queue: Promise<void> = Promise.resolve()

  private _generation: number = 0

  private _placed: ((value: number | undefined) => void) | undefined

  constructor(private _ports: LessonPorts) {}

  get state(): LessonState { return this.store.get() }

  offer(lessons: Lesson[]): void { this.store.set({ ...this.state, offered: lessons }) }

  private _then(work: () => Promise<void>): Promise<void> {
    this._queue = this._queue.then(work, work)
    return this._queue
  }

  // The learner's placed value for a step that predicts.
  predicted(value: number): void {
    const placed = this._placed
    this._placed = undefined
    placed?.(value)
  }

  private _cancelPrediction(): void {
    const placed = this._placed
    this._placed = undefined
    placed?.(undefined)
  }

  start(lesson: Lesson): Promise<void> {
    this._cancelPrediction()
    const generation = ++this._generation
    return this._then(async () => {
      this.store.set({ ...IDLE, offered: this.state.offered, lesson, phase: 'opening' })
      const answer = await this._ports.open({ oracle: lesson.context.oracle, context: lesson.context.context, params: lesson.context.params ?? {} })
      if (generation !== this._generation) { return }
      if (!answer.ok) { this.store.set({ ...this.state, phase: 'failed', reason: answer.reason }); return }
      await this._enter(0, generation)
    })
  }

  next(): Promise<void> { return this.goTo(this.state.index + 1) }

  previous(): Promise<void> { return this.goTo(this.state.index - 1) }

  goTo(index: number): Promise<void> {
    this._cancelPrediction()
    const generation = this._generation
    return this._then(async () => {
      const lesson = this.state.lesson
      if (!lesson || generation !== this._generation || index < 0 || index >= lesson.steps.length || this.state.phase === 'opening' || this.state.phase === 'failed') { return }
      await this._enter(index, generation)
    })
  }

  stop(): void {
    this._cancelPrediction()
    this._ports.showPrediction(undefined)
    this._generation++
    this.store.set({ ...IDLE, offered: this.state.offered })
  }

  private _waitText(wait: LessonWait, count: number): string {
    const label = this._ports.kindLabel(wait.kind)
    const target = wait.atMost === 0 ? 'until none are left' : wait.atMost !== undefined ? `until at most ${wait.atMost} are left` : `for at least ${wait.atLeast}`
    return `${target} (${label}: ${count} now)`
  }

  private _met(wait: LessonWait, count: number): boolean {
    return wait.atMost !== undefined ? count <= wait.atMost : count >= (wait.atLeast as number)
  }

  // A wait that runs out is a problem of its step, never a silent skip.
  private async _wait(wait: LessonWait, generation: number): Promise<string | undefined> {
    const started = this._ports.now(), timeout = wait.timeoutMs ?? DEFAULT_WAIT_MS
    for (;;) {
      const count = this._ports.count(wait.kind)
      if (this._met(wait, count)) { return undefined }
      if (this._ports.now() - started >= timeout) { return `Waited ${Math.round(timeout / 1000)} s ${this._waitText(wait, count)}` }
      this.store.set({ ...this.state, phase: 'waiting', waiting: `Next waits ${this._waitText(wait, count)}` })
      await this._ports.sleep(WAIT_POLL_MS)
      if (generation !== this._generation) { return undefined }
    }
  }

  private async _enter(index: number, generation: number): Promise<void> {
    const lesson = this.state.lesson as Lesson
    const step = lesson.steps[index]
    const { commands } = this._ports
    const problems: string[] = [], notes: string[] = []
    let details: DetailsDocument | undefined
    this.store.set({ ...this.state, index, phase: 'entering', problems: { ...this.state.problems, [index]: [] }, notes: { ...this.state.notes, [index]: [] }, details: { ...this.state.details, [index]: undefined } })

    if (step.view) {
      const answer = commands.chooseView(step.view)
      if (!answer.ok) { problems.push(`View ${step.view}: ${answer.reason}`) }
    }
    if (step.layers) {
      const answer = commands.setLayers({ ...step.layers })
      if (!answer.ok) { problems.push(`Layers: ${answer.reason}`) }
    }
    this._ports.showPrediction(undefined)
    let predicted: number | undefined
    if (step.predict) {
      // The whole view must be in sight to predict in it, and a selection left from an earlier step could give the answer.
      this._ports.clearSelection()
      commands.home()
      this.store.set({ ...this.state, phase: 'predicting', predicting: { prompt: step.predict.prompt, axis: step.predict.axis } })
      predicted = await new Promise<number | undefined>((resolve) => { this._placed = resolve })
      if (generation !== this._generation || predicted === undefined) { return }
      this.store.set({ ...this.state, phase: 'entering', predicting: undefined })
    }
    let focus: EntityRef | undefined
    if (step.focus) {
      const found = commands.resolveNode(step.focus)
      if (!found.ok) { problems.push(`Focus ${step.focus}: ${found.reason}`) } else {
        const answer = commands.focus(found.ref)
        if (answer.ok) { focus = found.ref } else { problems.push(`Focus ${step.focus}: ${answer.reason}`) }
      }
    }
    for (const entry of step.run ?? []) {
      if (generation !== this._generation) { return }
      if (entry.on === 'focus' && !focus) { problems.push(`${entry.intent}: this step has no focus to run it on`); continue }
      const outcome = await this._ports.runIntent(entry.intent, entry.on === 'focus' && focus ? focus : 'scene', entry.params ?? {})
      if (!outcome.ok) { problems.push(`${entry.intent}: ${outcome.reason}`); continue }
      if (outcome.text) { notes.push(outcome.text) }
      if (outcome.details) { details = outcome.details }
    }

    if (step.waitFor) {
      const problem = await this._wait(step.waitFor, generation)
      if (generation !== this._generation) { return }
      if (problem) { problems.push(problem) }
    }

    let prediction: PredictionResult | undefined
    if (step.predict && predicted !== undefined) {
      const answer = this._ports.valueOf(step.predict.answer, step.predict.axis)
      if (answer === undefined) { problems.push(`Answer ${step.predict.answer}: the scene has no value for it on this view's ${step.predict.axis} axis`) } else {
        prediction = { ...checkPrediction(predicted, answer, step.predict.tolerance), terms: this._ports.describe(step.predict.axis, predicted, answer, step.predict.tolerance, step.predict.answer) }
        this._ports.showPrediction(prediction, step.predict.answer)
      }
    }

    if (generation !== this._generation) { return }
    this.store.set({
      ...this.state, index, phase: 'ready', waiting: undefined, predictions: { ...this.state.predictions, [index]: prediction },
      problems: { ...this.state.problems, [index]: problems },
      notes: { ...this.state.notes, [index]: notes },
      details: { ...this.state.details, [index]: details },
    })
  }
}
