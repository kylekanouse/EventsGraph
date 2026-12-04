import type { Pose } from '../../../contract'
import { Scheduler, realScheduler } from '../../viewmodel/store'

// How long after data arrives a layout that has not settled is framed anyway.
export const FIT_WAIT_MS: number = 3000

export interface FitPorts {
  onSettled(listener: () => void): () => void
  onLoaded(listener: () => void): () => void
  // The pose that frames what is visible now, or undefined while nothing is.
  pose(): Pose | undefined
  apply(pose: Pose): void
  // Whether data has arrived already, as when the view changes on a scene that is drawn.
  drawn(): boolean
}

/**
 * fitOnce
 *
 * @description Frames what is visible once: when the layout first settles with something to show, or FIT_WAIT_MS
 *              after data arrives if it has not. Later layout, data and changes never move the camera again.
 *              Returns a cancel.
 */

export const fitOnce = (ports: FitPorts, scheduler: Scheduler = realScheduler): () => void => {
  let timer: unknown, done = false
  const offs: Array<() => void> = []
  const cancel = (): void => {
    done = true
    if (timer !== undefined) { scheduler.clearTimeout(timer) }
    offs.splice(0).forEach((off) => off())
  }
  const attempt = (): void => {
    if (done) { return }
    const pose = ports.pose()
    if (!pose) { return }
    cancel()
    ports.apply(pose)
  }
  // A timer that finds nothing to frame lets the next data start another.
  const wait = (): void => { if (timer === undefined) { timer = scheduler.setTimeout(() => { timer = undefined; attempt() }, FIT_WAIT_MS) } }
  offs.push(ports.onSettled(attempt), ports.onLoaded(wait))
  if (ports.drawn()) { wait() }
  return cancel
}
