import { OracleAdapter } from '../OracleAdapter'
import { basicNetwork } from './basicnetwork/basicNetwork'
import { dummyData } from './dummydata/dummyData'

export const inProcessOracles = (): OracleAdapter[] => [basicNetwork, dummyData]
