import { OracleAdapter } from '../OracleAdapter'
import { basicNetwork } from './basicnetwork/basicNetwork'
import { dummyData } from './dummydata/dummyData'
import { mathematics } from './mathematics/mathematics'
import { numberCloud } from './numbercloud/numberCloud'
import { routing } from './routing/routing'
import { supplyNetwork } from './supplynetwork/supplyNetwork'

export const inProcessOracles = (): OracleAdapter[] => [basicNetwork, dummyData, routing(), supplyNetwork(), numberCloud(), mathematics()]
