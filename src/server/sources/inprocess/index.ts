import { OracleAdapter } from '../OracleAdapter'
import { basicNetwork } from './basicnetwork/basicNetwork'
import { dummyData } from './dummydata/dummyData'
import { quakes } from './quakes/quakes'

export const inProcessOracles = (): OracleAdapter[] => [basicNetwork, dummyData, quakes]
