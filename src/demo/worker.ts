import { serveDemo } from './world'
import { Port } from './wire'

serveDemo(globalThis as unknown as Port)
