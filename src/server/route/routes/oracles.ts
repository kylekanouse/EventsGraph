import router from '../router'
import { Request, Response } from 'express'
import EventsGraphDataRepo from '../../lib/repos/EventsGraphDataRepo'
import { ManifestSchema } from '../../../contract'
import { logger } from '../../lib/logger'

router.route('/oracles')
  .get(async (_req: Request, res: Response) => {
    await EventsGraphDataRepo.refreshUnavailable()
    const oracles = EventsGraphDataRepo.getManifests().filter((manifest) => {
      const checked = ManifestSchema.safeParse(manifest)
      if (!checked.success) { logger.error({ oracle: manifest.oracle.id, issues: checked.error.issues }, 'GET oracles: invalid manifest') }
      return checked.success
    })
    res.json({ oracles })
  })

export default router
