import { describe, expect, it } from 'vitest'
import { Lesson, OpenFeedRequest } from '../../../contract'
import LessonRunner, { LessonPorts } from '../Lesson'
import { EntityRef } from '../refs'
import { LayerChange } from '../sceneCommands'

const LESSON: Lesson = {
  id: 'sieve', title: 'The sieve',
  context: { oracle: 'mathematics', context: 'sieve', params: { n: 100 } },
  steps: [
    { title: 'Rows', text: 'Numbers in rows.', view: 'square', layers: { hide: ['relation:crossedOutBy'] }, run: [{ intent: 'restart' }, { intent: 'pause' }] },
    { title: 'Two', text: 'Two is prime.', focus: '2', run: [{ intent: 'factor', on: 'focus' }] },
    { title: 'Missing', text: 'Names what is not there.', view: 'spiral', layers: { show: ['type:Prime', 'type:Nope'] }, focus: '999', run: [{ intent: 'factor', on: 'focus' }, { intent: 'launch' }] },
  ],
}

const fakePorts = (openOk: boolean = true) => {
  const calls: string[] = []
  const clock = { now: 0, counts: {} as Record<string, number>, values: {} as Record<string, number>, onSleep: (): void => {} }
  const ports: LessonPorts = {
    count: (kind) => clock.counts[kind] ?? 0,
    kindLabel: (kind) => kind.toLowerCase(),
    now: () => clock.now,
    sleep: async (ms) => { clock.now += ms; clock.onSleep() },
    valueOf: (node, axis) => clock.values[`${node}:${axis}`],
    describe: (axis, predicted, _answer, _tolerance, node) => ({ predicted: `${predicted} on ${axis}`, answer: node }),
    clearSelection: () => { calls.push('clear selection') },
    showPrediction: (result, node) => { if (result) { calls.push(`show ${result.outcome} ${node}`) } },
    open: async (request: OpenFeedRequest) => { calls.push(`open ${request.oracle}/${request.context} ${JSON.stringify(request.params)}`); return openOk ? { ok: true, feed: 'f1' } : { ok: false, reason: 'no such context' } },
    commands: {
      chooseView: (id) => { calls.push(`view ${id}`); return id === 'spiral' ? { ok: false, reason: 'no view spiral; the views are square, cloud' } : { ok: true } },
      setLayers: (change: LayerChange) => {
        calls.push(`layers ${JSON.stringify(change)}`)
        return change.show?.includes('type:Nope') ? { ok: false, reason: 'no layer type:Nope; the layers are type:Prime' } : { ok: true }
      },
      resolveNode: (id) => id === '999' ? { ok: false, reason: 'no node 999 in the scene' } : { ok: true, ref: { node: id } },
      focus: (ref: EntityRef) => { calls.push(`focus ${JSON.stringify(ref)}`); return { ok: true } },
      home: () => { calls.push('home') },
    },
    runIntent: async (intent, target, params) => {
      calls.push(`run ${intent} ${target === 'scene' ? 'scene' : JSON.stringify(target)} ${JSON.stringify(params)}`)
      if (intent === 'launch') { return { ok: false, reason: 'the context declares no intent launch' } }
      if (intent === 'factor') { return { ok: true, details: { sections: [{ title: 'Number', fields: [{ label: 'Number', value: 2 }] }] } } }
      return { ok: true, text: `${intent} done` }
    },
  }
  return { ports, calls, clock }
}

describe('the lesson runner', () => {

  it('opens the lesson\'s context, then enters the first step: view, layers, focus, then each intent in order', async () => {
    const { ports, calls } = fakePorts()
    const runner = new LessonRunner(ports)
    await runner.start(LESSON)
    expect(calls).toEqual([
      'open mathematics/sieve {"n":100}',
      'view square',
      'layers {"hide":["relation:crossedOutBy"]}',
      'run restart scene {}',
      'run pause scene {}',
    ])
    expect(runner.state).toMatchObject({ phase: 'ready', index: 0, problems: { 0: [] }, notes: { 0: ['restart done', 'pause done'] } })
  })

  it('runs an intent on the step\'s focus, and keeps the details it answers for the step', async () => {
    const { ports, calls } = fakePorts()
    const runner = new LessonRunner(ports)
    await runner.start(LESSON)
    calls.length = 0
    await runner.next()
    expect(calls).toEqual(['focus {"node":"2"}', 'run factor {"node":"2"} {}'])
    expect(runner.state.details[1]?.sections[0].title).toBe('Number')
  })

  it('records each view, layer, node and intent the scene lacks as a problem of that step, and applies the rest', async () => {
    const { ports, calls } = fakePorts()
    const runner = new LessonRunner(ports)
    await runner.start(LESSON)
    await runner.goTo(2)
    expect(runner.state.problems[2]).toEqual([
      'View spiral: no view spiral; the views are square, cloud',
      'Layers: no layer type:Nope; the layers are type:Prime',
      'Focus 999: no node 999 in the scene',
      'factor: this step has no focus to run it on',
      'launch: the context declares no intent launch',
    ])
    expect(calls).toContain('layers {"show":["type:Prime","type:Nope"]}')
    expect(runner.state.problems[0]).toEqual([])
  })

  it('steps back and forth within the lesson, never past its ends, and stops', async () => {
    const { ports } = fakePorts()
    const runner = new LessonRunner(ports)
    await runner.start(LESSON)
    await runner.previous()
    expect(runner.state.index).toBe(0)
    await runner.next()
    await runner.next()
    await runner.next()
    expect(runner.state.index).toBe(2)
    await runner.previous()
    expect(runner.state.index).toBe(1)
    runner.offer([LESSON])
    runner.stop()
    expect(runner.state).toMatchObject({ phase: 'idle', offered: [LESSON] })
    expect(runner.state.lesson).toBeUndefined()
  })

  it('holds a step until the scene has as many of a kind as it names, saying why, then lets the lesson go on', async () => {
    const { ports, clock } = fakePorts()
    const lesson: Lesson = { ...LESSON, steps: [{ title: 'Run', text: 'Watch it run.', run: [{ intent: 'play' }], waitFor: { kind: 'Unsieved', atMost: 0 } }, { title: 'Done', text: 'Done.' }] }
    clock.counts.Unsieved = 3
    const runner = new LessonRunner(ports)
    const seen: string[] = []
    clock.onSleep = () => {
      seen.push(`${runner.state.phase}: ${runner.state.waiting}`)
      clock.counts.Unsieved -= 1
    }
    await runner.start(lesson)
    expect(seen).toEqual(['waiting: Next waits until none are left (unsieved: 3 now)', 'waiting: Next waits until none are left (unsieved: 2 now)', 'waiting: Next waits until none are left (unsieved: 1 now)'])
    expect(runner.state).toMatchObject({ phase: 'ready', problems: { 0: [] } })
    expect(runner.state.waiting).toBeUndefined()
    await runner.next()
    expect(runner.state.index).toBe(1)
  })

  it('shows a wait that runs out as a problem of its step, never a silent skip', async () => {
    const { ports, clock } = fakePorts()
    clock.counts.Ball = 10
    const lesson: Lesson = { ...LESSON, steps: [{ title: 'Fill', text: 'Balls fall.', waitFor: { kind: 'Ball', atLeast: 300, timeoutMs: 2000 } }] }
    const runner = new LessonRunner(ports)
    await runner.start(lesson)
    expect(runner.state).toMatchObject({ phase: 'ready', problems: { 0: ['Waited 2 s for at least 300 (ball: 10 now)'] } })
  })

  it('waits for the learner to place a prediction, runs the reveal, then checks it against the answer node', async () => {
    const { ports, calls, clock } = fakePorts()
    clock.values['b6:x'] = 0
    const lesson: Lesson = { ...LESSON, steps: [{ title: 'Guess', text: 'Where will it peak?', predict: { prompt: 'Where will the tallest stack be?', axis: 'x', answer: 'b6', tolerance: 0.16 }, run: [{ intent: 'play' }] }] }
    const runner = new LessonRunner(ports)
    const started = runner.start(lesson)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runner.state).toMatchObject({ phase: 'predicting', predicting: { prompt: 'Where will the tallest stack be?', axis: 'x' } })
    expect(calls.filter((c) => c.startsWith('run'))).toEqual([])
    expect(calls.slice(-2)).toEqual(['clear selection', 'home'])
    runner.predicted(0.1)
    await started
    expect(calls.slice(-2)).toEqual(['run play scene {}', 'show ok b6'])
    expect(runner.state.predictions[0]).toMatchObject({ predicted: 0.1, answer: 0, outcome: 'ok', terms: { predicted: '0.1 on x', answer: 'b6' } })
  })

  it('marks a prediction outside the tolerance as a warning, and an answer the scene lacks as a problem', async () => {
    const { ports, clock } = fakePorts()
    clock.values['b6:x'] = 0
    const step = { title: 'Guess', text: 'Where?', predict: { prompt: 'Where?', axis: 'x' as const, answer: 'b6', tolerance: 0.16 } }
    const runner = new LessonRunner(ports)
    const started = runner.start({ ...LESSON, steps: [step, { ...step, predict: { ...step.predict, answer: 'gone' } }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    runner.predicted(0.5)
    await started
    expect(runner.state.predictions[0]).toMatchObject({ outcome: 'warning', error: 0.5 })
    const next = runner.next()
    await new Promise((resolve) => setTimeout(resolve, 0))
    runner.predicted(0)
    await next
    expect(runner.state.problems[1]).toEqual(['Answer gone: the scene has no value for it on this view\'s x axis'])
  })

  it('lets the learner leave a step that is waiting for a prediction', async () => {
    const { ports } = fakePorts()
    const step = { title: 'Guess', text: 'Where?', predict: { prompt: 'Where?', axis: 'x' as const, answer: 'b6', tolerance: 1 } }
    const runner = new LessonRunner(ports)
    void runner.start({ ...LESSON, steps: [{ title: 'Intro', text: 'Hello.' }, step] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    void runner.next()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runner.state.phase).toBe('predicting')
    await runner.previous()
    expect(runner.state).toMatchObject({ phase: 'ready', index: 0 })
  })

  it('says why when the lesson\'s context cannot be opened, and enters no step', async () => {
    const { ports, calls } = fakePorts(false)
    const runner = new LessonRunner(ports)
    await runner.start(LESSON)
    expect(runner.state).toMatchObject({ phase: 'failed', reason: 'no such context' })
    await runner.next()
    expect(calls).toEqual(['open mathematics/sieve {"n":100}'])
  })
})
