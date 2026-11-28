import { runLayoutLoop } from './layoutLoop'
import { LayoutPort } from './layoutProtocol'

runLayoutLoop(self as unknown as LayoutPort)
