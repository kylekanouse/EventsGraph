import { describe, expect, it } from 'vitest'
import { CompleteView } from '../../../../contract'
import { earnedViews } from '../earned'
import { place } from '../systems'

const values = (...xs: number[]) => xs.map((value) => ({ value }))

const axisOf = (view: CompleteView | undefined) => view?.space.system === 'cartesian' ? view.space.x : undefined

describe('earned number lines', () => {

  it('earn a number line, with Network beside it, when at least half of what is shown carries a value', () => {
    expect(earnedViews([...values(3, 7), {}]).map((v) => v.id)).toEqual(['network', 'line'])
    expect(earnedViews([...values(3), {}, {}]).map((v) => v.id)).toEqual([])
  })

  it('offer the log line only when every value is positive and they span more than two decades', () => {
    expect(earnedViews(values(1, 1000)).map((v) => v.id)).toEqual(['network', 'line', 'line-log'])
    expect(earnedViews(values(1, 100)).map((v) => v.id)).toEqual(['network', 'line'])
    expect(earnedViews(values(0, 1000)).map((v) => v.id)).toEqual(['network', 'line'])
    expect(earnedViews(values(-5, 1000)).map((v) => v.id)).toEqual(['network', 'line'])
  })

  it('fit the line\'s domain to what is shown when it is earned, and place every value on it', () => {
    const shown = values(2, 50, 20000)
    const views = earnedViews(shown)
    expect(axisOf(views[1])).toMatchObject({ coordinate: 'value', domain: [2, 20000], range: [-400, 400], constraint: 'pin' })
    expect(axisOf(views[2])).toMatchObject({ scale: 'log', domain: [2, 20000] })
    expect(place(views[1].space, {}, { value: 2 })?.constrain).toEqual({ x: -400, y: 0, z: 0 })
    expect(place(views[2].space, {}, { value: 20000 })?.constrain.x).toBeCloseTo(400)
    expect(place(views[1].space, {}, { value: 50 })?.pull).toBeUndefined()
  })

  it('start with every relation of the context hidden, which the viewer can show again', () => {
    const views = earnedViews(values(1, 10, 1000), undefined, new Map(), ['divisor', 'calls'])
    expect(views[1].layers).toEqual([{ id: 'relation:divisor', visible: false }, { id: 'relation:calls', visible: false }])
    expect(views[2].layers).toEqual(views[1].layers)
    expect(views[0].layers).toBeUndefined()
    expect(earnedViews([{ latitude: 1, longitude: 2 }], undefined, new Map(), ['calls'])[1].layers).toBeUndefined()
  })

  it('hold the fitted domain once earned, so later data never rescales the line or takes it away', () => {
    const held = new Map<string, CompleteView>()
    const first = earnedViews(values(1, 10, 1000), undefined, held)
    const later = earnedViews(values(1, 10, 1000, 1e6), undefined, held)
    expect(axisOf(later[1])?.domain).toEqual([1, 1000])
    expect(later[2]).toBe(first[2])
    expect(earnedViews([...values(5), {}, {}, {}], undefined, held).map((v) => v.id)).toEqual(['network', 'line', 'line-log'])
  })

  it('widen a domain with no span, and never offer anything for nothing shown', () => {
    expect(axisOf(earnedViews(values(7, 7))[1])?.domain).toEqual([6.5, 7.5])
    expect(earnedViews([])).toEqual([])
  })

  it('leave a map that stops being earned to come and go as before', () => {
    expect(earnedViews([{ latitude: 1, longitude: 2 }]).map((v) => v.id)).toEqual(['network', 'map', 'globe'])
    expect(earnedViews([{ latitude: 1, longitude: 2 }, {}, {}]).map((v) => v.id)).toEqual([])
  })
})
