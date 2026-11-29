export type Listener<T> = (value: T) => void

export interface Store<T> {
  get(): T
  set(next: T): void
  update(change: (current: T) => T): void
  subscribe(listener: Listener<T>): () => void
}

// Setting a value identical to the current one notifies no one, so a store never echoes its own state.
export const createStore = <T>(initial: T): Store<T> => {

  let value = initial
  const listeners = new Set<Listener<T>>()

  const set = (next: T): void => {
    if (Object.is(next, value)) { return }
    value = next
    ;[...listeners].forEach((listener) => listener(value))
  }

  return {
    get: () => value,
    set,
    update: (change) => set(change(value)),
    subscribe: (listener) => {
      listeners.add(listener)
      return (): void => { listeners.delete(listener) }
    },
  }
}

export interface Scheduler {
  setTimeout(cb: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  now(): number
}

export const realScheduler: Scheduler = {
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
}

// Publishes at most once per interval: the first change after a quiet spell waits out the interval, then the latest
// value is published once.
export const createThrottle = (publish: () => void, intervalMs: number, scheduler: Scheduler = realScheduler) => {

  let pending: unknown

  return {
    mark(): void {
      if (pending !== undefined) { return }
      pending = scheduler.setTimeout(() => { pending = undefined; publish() }, intervalMs)
    },
    flush(): void {
      if (pending !== undefined) { scheduler.clearTimeout(pending); pending = undefined }
      publish()
    },
    dispose(): void {
      if (pending !== undefined) { scheduler.clearTimeout(pending); pending = undefined }
    },
  }
}
