import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import { Store, createStore } from '../../viewmodel/store'

export const NEVER_PAUSED: Store<boolean> = createStore(false)

// While paused the DOM HUD cannot be seen, so components keep what they last showed instead of taking frame time
// from the headset; they catch up when the pause ends. Components stay mounted, so panels and drafts survive.
export const HudPaused = createContext<Store<boolean>>(NEVER_PAUSED)

export const useStore = <T>(store: Store<T>): T => {
  const paused = useContext(HudPaused)
  const shown = useRef<{ store: Store<T>, value: T }>({ store, value: store.get() })

  const subscribe = useCallback((notify: () => void) => {
    const offStore = store.subscribe(notify), offPaused = paused.subscribe(notify)
    return (): void => { offStore(); offPaused() }
  }, [store, paused])

  const snapshot = (): T => {
    if (!paused.get() || shown.current.store !== store) { shown.current = { store, value: store.get() } }
    return shown.current.value
  }

  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
