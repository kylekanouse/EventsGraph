import { describe, expect, it } from 'vitest'
import type { FoundationSpec, SpaceSpec } from '../../../contract'
import { axisWriting, predictionTerms } from '../predictionTerms'
import { checkPrediction, predictionText } from '../../viewmodel/Prediction'

const POWERS: SpaceSpec = { system: 'cartesian', x: { property: 'n', domain: [0, 30], range: [-300, 300] }, y: { property: 'size', domain: [0, 160], range: [-150, 250] } }
const POWER_GROUND: FoundationSpec[] = [
  { id: 'n', primitive: 'axis', generate: { axis: 'x', ticks: { step: 10 } } },
  { id: 'size', primitive: 'axis', generate: { axis: 'y', ticks: { step: 20, format: 'power' } } },
]
const BOARD: SpaceSpec = { system: 'cartesian', x: { property: 'across', domain: [-1, 1], range: [-300, 300] } }
const BOARD_GROUND: FoundationSpec[] = [{ id: 'floor', primitive: 'axis', generate: { axis: 'x' } }]
const SLOTS = [-2, -1, 0, 1, 2].map((i) => ({ name: `Slot ${i + 2}`, value: i / 2 }))

describe('a prediction in the learner\'s terms', () => {

  it('reads how the ground writes an axis: its ticks\' format, or nothing where it writes no values', () => {
    expect(axisWriting(POWERS, POWER_GROUND, 'y')).toEqual({ format: 'power', log: false })
    expect(axisWriting(POWERS, POWER_GROUND, 'x')).toEqual({ format: 'plain', log: false })
    expect(axisWriting(BOARD, BOARD_GROUND, 'x')).toBeUndefined()
    expect(axisWriting({ ...POWERS, y: { ...POWERS.y, scale: 'log', domain: [1, 1e9] } } as SpaceSpec, POWER_GROUND, 'y')).toEqual({ format: 'power', log: true })
  })

  it('writes values as the axis\'s ticks do, to the precision the tolerance asks for', () => {
    expect(predictionTerms({ format: 'power', log: false }, 80.3, 6.0206, 1, 'Point P', [])).toEqual({ predicted: '10⁸⁰', answer: 'Point P, at 10⁶' })
    expect(predictionTerms({ format: 'plain', log: false }, 12.34, 20, 0.5, 'n = 20', [])).toEqual({ predicted: '12.3', answer: 'n = 20, at 20' })
  })

  it('names the entity of the answer\'s type nearest the prediction where the axis has no written values', () => {
    expect(predictionTerms(undefined, 0.3, 0, 0.2, 'Slot 2', SLOTS)).toEqual({ predicted: 'Slot 3', answer: 'Slot 2' })
    expect(predictionTerms(undefined, 0.3, 0, 0.2, 'Slot 2', [])).toBeUndefined()
  })

  it('states the outcome in those terms, and falls back to the axis\'s units without them', () => {
    const hit = { ...checkPrediction(0.02, 0, 0.2), terms: { predicted: 'Slot 2', answer: 'Slot 2' } }
    const miss = { ...checkPrediction(80, 6.02, 1), terms: { predicted: '10⁸⁰', answer: 'Point P, at 10⁶' } }
    expect(predictionText(hit)).toBe('Your prediction, Slot 2, is close enough to the answer, Slot 2.')
    expect(predictionText(miss)).toBe('Your prediction, 10⁸⁰, is not close enough to the answer, Point P, at 10⁶.')
    expect(predictionText(checkPrediction(3, 6.02, 1))).toBe('Your prediction, 3, is 3.02 from the answer, 6.02: more than 1.')
  })
})
