import type { AxisSpec, FoundationSpec, SpaceSpec, TickFormat } from '../../contract'
import type { PredictionTerms } from '../viewmodel/Prediction'
import { axisText } from './foundation/ticks'

export interface AxisWriting { format: TickFormat, log: boolean }

/**
 * axisWriting
 *
 * @description How the view's ground writes values along one axis: the format of an axis foundation's ticks there, and
 *              whether the axis is logarithmic. Undefined when the ground writes no values on it.
 */

export const axisWriting = (space: SpaceSpec | undefined, foundation: ReadonlyArray<FoundationSpec> | undefined, axis: string): AxisWriting | undefined => {
  const ticks = foundation?.find((spec) => spec.primitive === 'axis' && spec.generate?.axis === axis && spec.generate.ticks)?.generate?.ticks
  if (!ticks) { return undefined }
  const spec = (space as Record<string, unknown> | undefined)?.[axis] as AxisSpec | undefined
  return { format: ticks.format ?? 'plain', log: spec?.scale === 'log' }
}

/**
 * predictionTerms
 *
 * @description A prediction and its answer in the learner's terms. Where the ground writes values on the axis, both
 *              are written as its ticks are, to the precision the tolerance asks for. Otherwise the prediction is
 *              named by the entity of the answer's own type nearest it on the axis, and the answer by its own name.
 */

export const predictionTerms = (
  writing: AxisWriting | undefined, predicted: number, answer: number, tolerance: number, answerName: string, alike: ReadonlyArray<{ name: string, value: number }>,
): PredictionTerms | undefined => {
  if (writing) {
    const places = Math.max(0, Math.ceil(-Math.log10(tolerance)))
    const text = (value: number): string => axisText(Number(value.toFixed(places)), writing.format, writing.log)
    return { predicted: text(predicted), answer: `${answerName}, at ${text(answer)}` }
  }
  if (!alike.length) { return undefined }
  const nearest = alike.reduce((best, entity) => Math.abs(entity.value - predicted) < Math.abs(best.value - predicted) ? entity : best)
  return { predicted: nearest.name, answer: answerName }
}
