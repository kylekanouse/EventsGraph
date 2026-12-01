import { afterEach, describe, it, expect, vi } from 'vitest'
import { OpenFeedAnswer } from '../../../contract'
import Session, { FEED_OPEN_LIMITS, FeedOpener } from '../Session'

const opener: FeedOpener = { prepare: async () => ({ start: async () => () => {} }) }

const request = { oracle: 'o', context: 'c', params: {} }

describe('the feed-open budget', () => {

  afterEach(() => { vi.restoreAllMocks() })

  it('refuses opens past the burst until the bucket refills, and never refuses a close', async () => {
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const session = new Session('s')
    const open = async (): Promise<OpenFeedAnswer> => {
      let answer: OpenFeedAnswer = { ok: false, reason: 'no answer' }
      const sub = await session.open(request, opener, (a) => { answer = a })
      if (sub) { expect(session.closeFeed(sub.feed)).toBe(true) }
      return answer
    }

    for (let i = 0; i < FEED_OPEN_LIMITS.burst; i++) { expect((await open()).ok).toBe(true) }
    expect(await open()).toEqual({ ok: false, reason: 'Too many feeds opened: at most 10 at once, then 1 a second' })

    now += 1000
    expect((await open()).ok).toBe(true)
    expect((await open()).ok).toBe(false)
  })

  it('spends nothing on an open refused for too many open feeds', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const session = new Session('s')
    const answers: OpenFeedAnswer[] = []
    for (let i = 0; i < 4 + FEED_OPEN_LIMITS.burst; i++) { await session.open(request, opener, (a) => answers.push(a)) }
    expect(answers.filter((a) => a.ok)).toHaveLength(4)
    session.closeAll()
    const after: OpenFeedAnswer[] = []
    for (let i = 0; i <= FEED_OPEN_LIMITS.burst - 4; i++) {
      const sub = await session.open(request, opener, (a) => after.push(a))
      if (sub) { session.closeFeed(sub.feed) }
    }
    expect(after.map((a) => a.ok)).toEqual([true, true, true, true, true, true, false])
  })
})
