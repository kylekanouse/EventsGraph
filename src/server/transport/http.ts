import { createHash, timingSafeEqual } from 'crypto'
import express, { NextFunction, Request, Response, Router } from 'express'
import OracleRegistry from '../sources/OracleRegistry'
import { FeaturedContexts } from '../sources/featured'
import type { Reloaded } from '../sources'
import { Lessons } from '../lessons/repository'
import { logger } from '../platform/logger'
import requestLogger from '../platform/requestLogger'
import { CONTRACT_VERSION, Gap, Manifest } from '../../contract'
import { curationGaps, gapsOf } from '../../compose/gaps'

const digest = (text: string): Buffer => createHash('sha256').update(text).digest()

// Without a configured token there is no operator, and every control is refused.
const operatorOnly = (token: string | undefined) => (req: Request, res: Response, next: NextFunction): void => {
  if (!token) { res.status(404).json({ ok: false, reason: 'operator controls are off' }); return }
  const given = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1]
  if (!given || !timingSafeEqual(digest(given), digest(token))) { res.status(401).json({ ok: false, reason: 'operator token required' }); return }
  next()
}

/**
 * healthz
 *
 * @description Whether the server is up and how many sources it can read, for a probe. Mounted outside /api, so
 *              it spends none of the API's rate limit; it names no source, since it needs no token.
 */

export const healthz = (registry: OracleRegistry) => (_req: Request, res: Response): void => {
  res.json({ ok: true, contract: CONTRACT_VERSION, sources: registry.readiness() })
}

// Mounted after every other route. Passing the request on is what gets it Express's 404.
export const unknownRoute = (req: Request, _res: Response, next: NextFunction): void => {
  logger.warn({ path: req.path }, 'Unknown route')
  next()
}

// The HTTP API under /api: the contract version the server speaks to viewers, the manifests of every oracle that can
// be reached, how many declared fields the server withholds from viewers, the effective ontology over them all, and
// the asset catalogue their views name. These sit beside the manifests because a manifest is the source's own.
// /api/featured lists the contexts the request menu highlights, and /api/lessons the lessons viewers may follow;
// /api/bootstrap gives all three in one body, which is what a page reads as it starts. Under /api/operator, the
// operator's controls, the gaps (what the served manifests leave viewers to guess), re-reading every source's
// manifest, and reloading the configuration.
export const createApiRouter = (registry: OracleRegistry, operatorToken?: string, featured: FeaturedContexts = new FeaturedContexts([]), lessons: Lessons = new Lessons([]), reload?: () => Reloaded): Router => {
  const router = express.Router()
  router.use(requestLogger)
  const oraclesBody = (oracles: Manifest[]) => ({ contractVersion: CONTRACT_VERSION, oracles, withheld: registry.withheld(), ontology: registry.ontology(), assets: registry.assets() })
  const gaps = async (): Promise<Gap[]> => {
    const manifests = await registry.manifests()
    return [...gapsOf(manifests), ...registry.droppedGaps(), ...curationGaps(manifests, registry.ontology())]
  }
  router.get('/oracles', async (_req: Request, res: Response) => {
    res.json(oraclesBody(await registry.manifests()))
  })
  router.get('/bootstrap', async (_req: Request, res: Response) => {
    const oracles = await registry.manifests()
    res.json({ ...oraclesBody(oracles), featured: featured.served(oracles), lessons: lessons.served(oracles) })
  })
  router.get('/featured', async (_req: Request, res: Response) => {
    res.json({ featured: featured.served(await registry.manifests()) })
  })
  router.get('/lessons', async (_req: Request, res: Response) => {
    res.json({ lessons: lessons.served(await registry.manifests()) })
  })
  router.use('/operator', operatorOnly(operatorToken))
  router.get('/operator/controls', (_req: Request, res: Response) => {
    res.json({ controls: registry.listControls() })
  })
  router.get('/operator/gaps', async (_req: Request, res: Response) => {
    res.json({ gaps: await gaps() })
  })
  router.post('/operator/refresh', async (_req: Request, res: Response) => {
    await registry.refreshAll()
    res.json({ ok: true, sources: registry.readiness(), gaps: await gaps() })
  })
  router.post('/operator/reload', async (_req: Request, res: Response) => {
    if (!reload) { res.status(404).json({ ok: false, reason: 'this server has no configuration to reload' }); return }
    const answer = reload()
    if (!answer.ok) { res.status(400).json(answer); return }
    const found = await gaps()
    res.json({ ok: true, changes: answer.changes, sources: registry.readiness(), gaps: found })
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
