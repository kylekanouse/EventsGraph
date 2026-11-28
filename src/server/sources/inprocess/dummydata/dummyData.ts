import { Link, Node } from '../../../../contract'
import { defineOracle } from '../defineOracle'
import basic from './data/basic.json'
import requestTypes from './data/request-types.json'
import singleNode from './data/single-node.json'

export const VARIANTS = ['basic', 'request', 'singleNode'] as const

export type Variant = typeof VARIANTS[number]

const GRAPHS: Record<Variant, { nodes: Node[], links: Link[] }> = { basic, request: requestTypes, singleNode }

// Fixed graphs: one snapshot of the chosen variant, then complete.
export const dummyData = defineOracle({
  id: 'dummydata',
  label: 'Dummy data',
  contexts: [{
    id: 'dummydata-basic',
    label: 'Fixed graph',
    streamable: false,
    params: {
      type: 'object',
      properties: { variant: { type: 'string', title: 'Variant', enum: [...VARIANTS], default: 'basic' } },
    },
    open: (params, sink) => {
      sink({ type: 'snapshot', graph: GRAPHS[params.variant as Variant] })
      sink({ type: 'complete' })
      return () => {}
    },
  }],
})
