import express, { Request, Response, Router } from 'express'
import OracleRegistry from '../sources/OracleRegistry'
import requestLogger from '../platform/requestLogger'

// The HTTP API under /api: today, the manifests of every oracle that can be reached.
export const createApiRouter = (registry: OracleRegistry): Router => {
  const router = express.Router()
  router.use(requestLogger)
  router.get('/oracles', async (_req: Request, res: Response) => {
    res.json({ oracles: await registry.manifests() })
  })
  return router
}
