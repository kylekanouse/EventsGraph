import express, { Request, Response, Router } from 'express'
import OracleRegistry from '../sources/OracleRegistry'
import requestLogger from '../platform/requestLogger'

// The HTTP API under /api: the manifests of every oracle that can be reached, and how many declared fields the
// server withholds from viewers. The count sits beside the manifests because a manifest is the source's own.
export const createApiRouter = (registry: OracleRegistry): Router => {
  const router = express.Router()
  router.use(requestLogger)
  router.get('/oracles', async (_req: Request, res: Response) => {
    res.json({ oracles: await registry.manifests(), withheld: registry.withheld() })
  })
  return router
}
