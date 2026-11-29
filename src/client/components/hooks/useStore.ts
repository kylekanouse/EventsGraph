import { useSyncExternalStore } from 'react'
import { Store } from '../../viewmodel/store'

export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get, store.get)
