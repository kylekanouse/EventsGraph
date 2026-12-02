import fs from 'fs'
import os from 'os'
import path from 'path'
import { AddressInfo } from 'net'
import { Server } from 'http'
import express from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Lesson, LessonSchema, LessonsFileSchema } from '../../../contract'
import { logger } from '../../platform/logger'
import { buildRegistry } from '../../sources'
import { createApiRouter } from '../../transport/http'
import { Lessons, builtinLessons, loadOperatorLessons, mergeLessons } from '../repository'

let server: Server | undefined

afterEach(() => {
  server?.close()
  vi.restoreAllMocks()
})

const lesson = (id: string, title: string, context = { oracle: 'mathematics', context: 'sieve' }): Lesson => ({ id, title, context, steps: [{ title: 'One', text: 'A step.' }] })

describe('the lesson schema', () => {

  it('takes a lesson whose steps name views, layers, a focus and intents to run', () => {
    expect(LessonsFileSchema.safeParse(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../lessons.example.json'), 'utf8'))).success).toBe(true)
    expect(LessonSchema.safeParse({ ...lesson('a', 'A'), steps: [{ title: 'S', text: 'T', view: 'square', layers: { show: ['type:Prime'], hide: [], solo: 'type:Prime' }, focus: '97', run: [{ intent: 'factor', on: 'focus' }, { intent: 'speed', params: { speed: 5 } }] }] }).success).toBe(true)
  })

  it('refuses a lesson without steps, a step without text, unknown keys, too many runs, or a run on anything but the scene or the focus', () => {
    const base = lesson('a', 'A')
    expect(LessonSchema.safeParse({ ...base, steps: [] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: '' }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, colour: 'red' }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', run: Array.from({ length: 6 }, () => ({ intent: 'step' })) }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', run: [{ intent: 'factor', on: 'node' }] }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T'.repeat(2001) }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', waitFor: { kind: 'Ball', atLeast: 1, atMost: 2 } }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', waitFor: { kind: 'Ball' } }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', waitFor: { kind: 'Ball', atLeast: 300, timeoutMs: 999 } }] }).success).toBe(false)
    expect(LessonSchema.safeParse({ ...base, steps: [{ title: 'S', text: 'T', waitFor: { kind: 'Ball', atLeast: 300, timeoutMs: 30000 } }] }).success).toBe(true)
  })
})

describe('the lessons repository', () => {

  it('ships the sieve, times tables, a bell curve and the growth race, every one served against the built-in manifests', () => {
    const builtins = builtinLessons()
    expect(builtins.map((l) => l.id)).toEqual(['sieve', 'times-tables', 'galton', 'growth-race'])
    expect(new Lessons(builtins).served(buildRegistry().listManifests())).toEqual(builtins)
  })

  it('merges the operator\'s lessons over the built-in ones by id, the operator\'s winning', () => {
    const merged = mergeLessons([lesson('a', 'Built in A'), lesson('b', 'Built in B')], [lesson('b', 'Operator B'), lesson('c', 'Operator C')])
    expect(merged.map((l) => [l.id, l.title])).toEqual([['a', 'Built in A'], ['b', 'Operator B'], ['c', 'Operator C']])
  })

  it('reads the operator\'s file, and ignores one that is missing or invalid with a log line', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-'))
    const good = path.join(dir, 'good.json'), bad = path.join(dir, 'bad.json')
    fs.writeFileSync(good, JSON.stringify({ lessons: [lesson('x', 'X')] }))
    fs.writeFileSync(bad, JSON.stringify({ lessons: [{ id: 'x' }] }))
    const error = vi.spyOn(logger, 'error').mockImplementation((() => undefined) as never)
    expect(loadOperatorLessons(good).map((l) => l.id)).toEqual(['x'])
    expect(loadOperatorLessons(bad)).toEqual([])
    expect(loadOperatorLessons(path.join(dir, 'missing.json'))).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)
    fs.rmSync(dir, { recursive: true })
  })

  it('leaves out a lesson whose context is not served, whose params break its schema, or which runs an undeclared intent, once each', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation((() => undefined) as never)
    const lessons = new Lessons([
      lesson('gone', 'Gone', { oracle: 'retired', context: 'x' }),
      { ...lesson('big', 'Big'), context: { oracle: 'mathematics', context: 'sieve', params: { n: 99999 } } },
      { ...lesson('odd', 'Odd'), steps: [{ title: 'S', text: 'T', run: [{ intent: 'launch' }] }] },
      lesson('ok', 'OK'),
    ])
    const manifests = buildRegistry().listManifests()
    expect(lessons.served(manifests).map((l) => l.id)).toEqual(['ok'])
    lessons.served(manifests)
    expect(warn.mock.calls.map(([fields]) => (fields as { reason: string }).reason)).toEqual(['no such context is served', 'n is above 2000', 'its context declares no intent launch'])
  })

  it('serves the lessons at GET /api/lessons', async () => {
    const app = express()
    app.use('/api', createApiRouter(buildRegistry(), undefined, undefined, new Lessons(builtinLessons())))
    server = app.listen(0)
    await new Promise((resolve) => server?.once('listening', resolve))
    const body = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/lessons`)).json()
    expect(LessonsFileSchema.parse(body).lessons.map((l) => l.id)).toEqual(['sieve', 'times-tables', 'galton', 'growth-race'])
  })
})
