import { OracleAdapter } from '../OracleAdapter'
import { basicNetwork } from './basicnetwork/basicNetwork'
import { dummyData } from './dummydata/dummyData'
import { routing } from './routing/routing'

export const inProcessOracles = (): OracleAdapter[] => [basicNetwork, dummyData, routing()]
