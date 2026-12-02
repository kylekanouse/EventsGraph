/**
 * Process
 *
 * @description A deterministic sequence of steps over a structure. Position k can always be rebuilt by resetting
 *              and taking k steps, so a run can be stepped back by replaying it.
 */

export interface Process<E> {
  readonly stepCount: number
  // How many steps the whole run has; Infinity for one that never ends.
  readonly length: number
  step(): E[]
  reset(): void
}

export const finished = (process: Process<unknown>): boolean => process.stepCount >= process.length
