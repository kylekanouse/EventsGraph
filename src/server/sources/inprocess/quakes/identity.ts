import { associate } from '../../../../compose/association'
import { EventIdAnswer } from './apis'
import { QuakeRecord } from './records'

export type MatchMethod = 'eventid' | 'rule'

export interface Match {
  method: MatchMethod
  misfit?: number
}

export interface Identity {
  // Reports that are one earthquake, by `${agency}:${id}`, the USGS report first. Unmatched reports are left out.
  groups: string[][]
  // How each matched report was matched, by `${agency}:${id}`.
  matches: Map<string, Match>
}

export const recordRef = (record: QuakeRecord): string => `${record.agency}:${record.id}`

/**
 * resolveIdentity
 *
 * @description Which USGS and EMSC reports are the same earthquake. EventID's answer wins where there is one: a
 *              counterpart it names is paired, and "no counterpart" leaves the USGS report alone. Reports EventID was
 *              not asked about are paired by the same published rule, run here over what was fetched. The world
 *              gives each group its stable key.
 */

export const resolveIdentity = (usgs: ReadonlyArray<QuakeRecord>, emsc: ReadonlyArray<QuakeRecord>, answers: ReadonlyMap<string, EventIdAnswer>): Identity => {

  const groups: string[][] = [], matches = new Map<string, Match>()
  const pairedUsgs = new Set<string>(), pairedEmsc = new Set<string>()
  const emscBySource = new Map(emsc.filter((record) => record.sourceId).map((record) => [record.sourceId as string, record]))

  const pair = (u: QuakeRecord, e: QuakeRecord, match: Match): void => {
    groups.push([recordRef(u), recordRef(e)])
    matches.set(recordRef(u), match)
    matches.set(recordRef(e), match)
    pairedUsgs.add(u.id)
    pairedEmsc.add(e.id)
  }

  usgs.forEach((u) => {
    const answer = answers.get(u.id)
    const e = answer?.emscSourceId ? emscBySource.get(answer.emscSourceId) : undefined
    if (e && !pairedEmsc.has(e.id)) { pair(u, e, { method: 'eventid', ...(answer?.misfit !== undefined ? { misfit: answer.misfit } : {}) }) }
  })

  const left = usgs.filter((u) => !pairedUsgs.has(u.id) && !answers.has(u.id)), right = emsc.filter((e) => !pairedEmsc.has(e.id))
  associate(left, right).forEach(([i, j, misfit]) => pair(left[i], right[j], { method: 'rule', misfit }))

  return { groups, matches }
}
