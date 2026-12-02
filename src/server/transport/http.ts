import { createHash, timingSafeEqual } from 'crypto'
import express, { NextFunction, Request, Response, Router } from 'express'
import OracleRegistry from '../sources/OracleRegistry'
import requestLogger from '../platform/requestLogger'
import { CONTRACT_VERSION } from '../../contract'
import { curationGaps, gapsOf } from '../../compose/gaps'

const digest = (text: string): Buffer => createHash('sha256').update(text).digest()

// Without a configured token there is no operator, and every control is refused.
const operatorOnly = (token: string | undefined) => (req: Request, res: Response, next: NextFunction): void => {
  if (!token) { res.status(404).json({ ok: false, reason: 'operator controls are off' }); return }
  const given = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1]
  if (!given || !timingSafeEqual(digest(given), digest(token))) { res.status(401).json({ ok: false, reason: 'operator token required' }); return }
  next()
}

// The HTTP API under /api: the contract version the server speaks to viewers, the manifests of every oracle that can
// be reached, how many declared fields the server withholds from viewers, the effective ontology over them all, and
// the asset catalogue their views name. These sit beside the manifests because a manifest is the source's own.
// Under /api/operator, the operator's controls, and the gaps: what the served manifests leave viewers to guess.
export const createApiRouter = (registry: OracleRegistry, operatorToken?: string): Router => {
  const router = express.Router()
  router.use(requestLogger)
  router.get('/oracles', async (_req: Request, res: Response) => {
    const oracles = await registry.manifests()
    res.json({ contractVersion: CONTRACT_VERSION, oracles, withheld: registry.withheld(), ontology: registry.ontology(), assets: registry.assets() })
  })
  router.use('/operator', operatorOnly(operatorToken))
  router.get('/operator/controls', (_req: Request, res: Response) => {
    res.json({ controls: registry.listControls() })
  })
  router.get('/operator/gaps', async (_req: Request, res: Response) => {
    const manifests = await registry.manifests()
    res.json({ gaps: [...gapsOf(manifests), ...registry.droppedGaps(), ...curationGaps(manifests, registry.ontology())] })
  })
  router.post('/operator/controls/:oracle/:context/:control', async (req: Request, res: Response) => {
    try {
      const text = await registry.runControl(req.params.oracle, req.params.context, req.params.control, req.body?.params ?? {}, { by: 'operator' })
      res.json({ ok: true, text })
    } catch (err) {
      res.status(400).json({ ok: false, reason: (err as Error).message })
    }
  })
  return router
}
