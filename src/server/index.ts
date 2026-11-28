// Load dotenv first thing
require('dotenv').config({ path: process.cwd() + '/src/server/.env' })

import express, {Request, Response, Router, Express} from 'express'
import { logger } from './lib/logger'
import bodyParser from 'body-parser'
import http, { Server } from "http"
import helmet from 'helmet'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import router from './route'
import initializeSocketIO from "./socket"
import EventsGraphDataRepo from './lib/repos/EventsGraphDataRepo'
import RemoteHttpSseOracle from './sources/RemoteHttpSseOracle'
import McpOracle from './sources/McpOracle'
import { loadSourcesConfig } from './sources/config'

// call express
const app: Express = express() // define our app using express

// Security middleware
app.use(helmet({
  contentSecurityPolicy: false  // Disable CSP initially (Three.js needs inline scripts)
}))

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

// Setup socket
initializeSocketIO(io)

// Remote sources: read their manifests in the background; one that is down is retried when the oracles are listed
loadSourcesConfig().oracles.forEach((config) => {
  EventsGraphDataRepo.registerRemote(config.adapter === 'mcp' ? new McpOracle(config) : new RemoteHttpSseOracle(config))
})
void Promise.all(EventsGraphDataRepo.remoteOracles().map((oracle) => oracle.refresh()))

// Send index.html on root request
app.use(express.static('dist'))
app.get('/', (req:Request, res:Response) => {
    logger.info('sending index.html')
    res.sendFile('/dist/index.html')
})

// REGISTER ROUTES
// all of the routes will be prefixed with /api
const routes: Router[] = Object.values(router)
app.use('/api', routes)

app.get('*', function(req, res) {
  logger.warn({ path: req.path }, 'Unknown route')
})

// START THE SERVER
// =============================================================================
server.listen(port)
logger.info({ port }, 'App listening')
