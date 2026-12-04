// Load dotenv first thing
require('dotenv').config({ path: process.cwd() + '/src/server/.env' })

import express, {Request, Response, Express} from 'express'
import { logger } from './platform/logger'
import { contentSecurityPolicy } from './platform/csp'
import { listenHost } from './platform/host'
import bodyParser from 'body-parser'
import http, { Server } from "http"
import helmet from 'helmet'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import initializeSocketIO from "./transport/socket"
import { buildRegistry, reloadSources } from './sources'
import { loadSourcesConfig } from './sources/config'
import { featuredFor } from './sources/featured'
import { loadLessons } from './lessons/repository'
import { loadOperatorOntology } from './sources/ontology'
import { createApiRouter, healthz } from './transport/http'
import SceneControl from './agent/SceneControl'
import { startControlServer } from './agent/ControlServer'
import ModelProxy from './assistant/ModelProxy'
import { proxyConfig } from './assistant/config'
import SessionRegistry from './session/SessionRegistry'
import RoomRegistry from './room/RoomRegistry'

// call express
const app: Express = express() // define our app using express

// Security middleware
app.use(helmet({ contentSecurityPolicy: contentSecurityPolicy() }))

const allowedOrigins = (process.env.CLIENT_BASE_URL || 'http://localhost:3000,http://localhost:3001,http://localhost:3002').split(',')

app.use(cors({
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
}))

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 100,                    // 100 requests per window
  standardHeaders: true,
  legacyHeaders: false,
})
app.use('/api', apiLimiter)

// configure app to use bodyParser for
// Getting data from body of requests
app.use(bodyParser.json())
app.use(bodyParser.urlencoded({extended: true}))

const port: number            = Number(process.env.PORT) || 8050 // set our port

// Connect Server with express app
const server: Server          = new http.Server(app)

// Setup websocket
const io = require("socket.io")(server, {
  cors: {
    origin: allowedOrigins,
  }
})

// Every oracle: the in-process ones and those configured in the sources file. Remote manifests are read in the
// background; one that is down is retried when the oracles are listed.
const sources = loadSourcesConfig()
const registry = buildRegistry(sources, {}, loadOperatorOntology())
void registry.refreshAll()

// Setup socket
// The model proxy is off unless the operator names a model for it.
const assistantConfig = proxyConfig()
const assistant = assistantConfig ? new ModelProxy(assistantConfig) : undefined
if (assistantConfig) { logger.info({ model: assistantConfig.model, api: assistantConfig.api }, 'assistant: model proxy on') }

const sessions = initializeSocketIO(io, registry, new SessionRegistry(), new RoomRegistry(), assistant)

// Agent control is off unless a port is configured; it listens on loopback only.
if (process.env.EVENTSGRAPH_CONTROL_PORT) {
  const control = new SceneControl({
    sessions,
    manifests: () => registry.manifests(),
    actions: registry,
  })
  startControlServer({ control, port: Number(process.env.EVENTSGRAPH_CONTROL_PORT), token: process.env.EVENTSGRAPH_CONTROL_TOKEN || undefined })
    .catch((err) => logger.error({ err }, 'agent control: could not start'))
}

// Send index.html on root request
app.use(express.static('dist'))
app.get('/', (req:Request, res:Response) => {
    logger.info('sending index.html')
    res.sendFile('/dist/index.html')
})

app.get('/healthz', healthz(registry))
const featured = featuredFor(sources)
app.use('/api', createApiRouter(registry, process.env.EVENTSGRAPH_OPERATOR_TOKEN || undefined, featured, loadLessons(), () => reloadSources({ registry, featured })))

app.get('*', function(req, res) {
  logger.warn({ path: req.path }, 'Unknown route')
})

// START THE SERVER
// =============================================================================
const { host, loopback } = listenHost()
server.listen(port, host)
logger.info({ host, port }, 'App listening')
if (!loopback) {
  logger.warn({ host }, 'The viewer server is reachable from the network: anyone who reaches it can open feeds and use the model proxy. Expose it only to trusted viewers')
}
