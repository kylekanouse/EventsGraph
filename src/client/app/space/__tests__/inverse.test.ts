import { describe, expect, it } from 'vitest'
import { SpaceSpec } from '../../../../contract'
import { axisInverse, axisValue } from '../scales'
import { flatPlane, place, unplace } from '../systems'
import { checkPrediction, predictionActivity, PREDICTION_CHECKED } from '../../../viewmodel/Prediction'

const board: SpaceSpec = {
  system: 'cartesian',
  x: { property: 'across', domain: [-1, 1], range: [-300, 300], constraint: 'pin' },
  y: { property: 'up', domain: [0, 2], range: [-200, 250], constraint: 'pin' },
  z: { property: 'up', domain: [0, 1], range: [0, 0], constraint: 'pin' },
}

const logLine: SpaceSpec = { system: 'cartesian', x: { property: 'v', scale: 'log', domain: [1, 10000], range: [-400, 400], constraint: 'pin' }, y: { property: 'v', domain: [0, 1], range: [0, 0], constraint: 'pin' } }

const clock: SpaceSpec = { system: 'polar', radius: { property: 'r', domain: [0, 10], range: [0, 200], constraint: 'pin' }, angle: { property: 'turn', domain: [0, 360], range: [0, 360], constraint: 'pin' } }

describe('inverse placement', () => {

  it('reads a place on a linear, log or time axis back as the value it stands for', () => {
    const across = { property: 'across', domain: [-1, 1] as [number, number], range: [-300, 300] as [number, number] }
    ;[-1, -0.25, 0, 0.7, 1].forEach((v) => expect(axisInverse(across, axisValue(across, v) as number)).toBeCloseTo(v, 9))
    expect(axisInverse({ property: 'v', scale: 'log', domain: [1, 10000], range: [-400, 400] }, 0)).toBeCloseTo(100, 9)
    expect(axisInverse({ property: 'v', scale: 'ordinal', order: ['a', 'b'], range: [0, 10] }, 5)).toBeUndefined()
    expect(axisInverse({ property: 'v', domain: [0, 1], range: [0, 0] }, 0)).toBeUndefined()
  })

  it('finds the plane a flat space lies in, and none for a space with depth', () => {
    expect(flatPlane(board)).toEqual({ axis: 'z', at: 0 })
    expect(flatPlane(logLine)).toEqual({ axis: 'y', at: 0 })
    expect(flatPlane(clock)).toEqual({ axis: 'y', at: 0 })
    expect(flatPlane({ system: 'cartesian', x: { property: 'a', range: [0, 10] } })).toBeUndefined()
    expect(flatPlane({ system: 'spherical', lat: { property: 'lat' }, lon: { property: 'lon' } })).toBeUndefined()
  })

  it('reads a point in a flat cartesian or polar space back as the values place() put there', () => {
    const p = place(board, { across: 0.5, up: 1.2 })?.constrain
    expect(unplace(board, [p?.x as number, p?.y as number, 0])).toMatchObject({ x: 0.5, y: 1.2 })
    expect(unplace(board, [p?.x as number, p?.y as number, 0]).z).toBeUndefined()
    const q = place(clock, { r: 5, turn: 90 })?.constrain
    const back = unplace(clock, [q?.x as number, 0, q?.z as number])
    expect(back.radius).toBeCloseTo(5, 9)
    expect(back.angle).toBeCloseTo(90, 9)
    expect(unplace(logLine, [0, 0, 0]).x).toBeCloseTo(100, 9)
  })
})

describe('a prediction', () => {

  it('is ok within its tolerance and a warning outside it, as the viewer\'s own occurrence', () => {
    expect(checkPrediction(5.5, 6.02, 1)).toMatchObject({ outcome: 'ok' })
    const miss = checkPrediction(3, 6.02, 1)
    expect(miss).toMatchObject({ outcome: 'warning' })
    expect(miss.error).toBeCloseTo(3.02, 9)
    expect(predictionActivity(miss, 'n', 'p1', 0)).toEqual({ id: 'p1', at: '1970-01-01T00:00:00.000Z', kind: PREDICTION_CHECKED, node: 'n', outcome: 'warning', label: 'Your prediction, 3, is 3.02 from the answer, 6.02: more than 1.' })
  })
})
