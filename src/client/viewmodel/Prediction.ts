import { Activity, Outcome } from '../../contract'

// The viewer's own occurrence when a prediction is checked; no source sends it.
export const PREDICTION_CHECKED: string = 'PredictionChecked'

// The prediction and the answer as the learner reads them, from the view's own axes and the scene's names.
export interface PredictionTerms {
  predicted: string
  answer: string
}

export interface PredictionResult {
  predicted: number
  answer: number
  error: number
  tolerance: number
  outcome: Outcome
  terms?: PredictionTerms
}

/**
 * checkPrediction
 *
 * @description A learner's placed value against the answer, along one axis in the axis's own units: `ok` within the
 *              tolerance, `warning` outside it. A miss is honestly a departure, so it is the one place a lesson's
 *              outcome is not `ok`.
 */

export const checkPrediction = (predicted: number, answer: number, tolerance: number): PredictionResult => {
  const error = Math.abs(predicted - answer)
  return { predicted, answer, error, tolerance, outcome: error <= tolerance ? 'ok' : 'warning' }
}

const shown = (value: number): string => Number(value.toPrecision(4)).toLocaleString('en-GB')

export const predictionText = (result: PredictionResult): string => result.terms
  ? `Your prediction, ${result.terms.predicted}, is ${result.outcome === 'ok' ? '' : 'not '}close enough to the answer, ${result.terms.answer}.`
  : result.outcome === 'ok'
  ? `Your prediction, ${shown(result.predicted)}, is within ${shown(result.tolerance)} of the answer, ${shown(result.answer)}.`
  : `Your prediction, ${shown(result.predicted)}, is ${shown(result.error)} from the answer, ${shown(result.answer)}: more than ${shown(result.tolerance)}.`

export const predictionActivity = (result: PredictionResult, node: string, id: string, at: number): Activity => ({
  id, at: new Date(at).toISOString(), kind: PREDICTION_CHECKED, node, outcome: result.outcome, label: predictionText(result),
})
