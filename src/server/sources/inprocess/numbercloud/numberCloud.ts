import { Node } from '../../../../contract'
import { OracleAdapter } from '../../OracleAdapter'
import { defineOracle } from '../defineOracle'
import { Size } from './domain/integers'
import { StoryId } from './adapter/activity'
import { factor } from './adapter/details'
import { NumberDeps, NumberHubs } from './NumberHub'
import { CONTEXT_ID, DESCRIPTION, FACTOR, encoding, fields, kinds, params, views } from './manifest'

export const createNumberCloud = (deps: NumberDeps): OracleAdapter => {
  const hubs = new NumberHubs(deps)
  return defineOracle({
    id: 'numbercloud',
    label: 'Demo: Number cloud',
    description: DESCRIPTION,
    contexts: [{
      id: CONTEXT_ID,
      label: 'Integers and their divisors',
      streamable: true,
      params,
      encoding,
      fields,
      kinds,
      views,
      actions: [{ action: FACTOR, run: async (target) => factor((target as Node | undefined)?.id) }],
      open: (values, sink) => hubs.subscribe({ size: values.size as Size, story: values.story as StoryId }, sink),
    }],
  })
}

export const numberCloud = (): OracleAdapter => createNumberCloud({
  now: () => Date.now(),
  setInterval: (run, ms) => setInterval(run, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
})
