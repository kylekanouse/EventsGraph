import { OracleAdapter } from '../OracleAdapter'
import { basicNetwork } from './basicnetwork/basicNetwork'
import { dummyData } from './dummydata/dummyData'
import { mathematics } from './mathematics/mathematics'
import { numberCloud } from './numbercloud/numberCloud'
import { routing } from './routing/routing'
import { supplyNetwork } from './supplynetwork/supplyNetwork'

// Routing calls public services whose terms the operator should read first, so it is there only when asked for.
export const inProcessOracles = (env: NodeJS.ProcessEnv = process.env): OracleAdapter[] => [
  basicNetwork, dummyData, ...(env.EVENTSGRAPH_ROUTING === 'on' ? [routing()] : []), supplyNetwork(), numberCloud(), mathematics(),
]
