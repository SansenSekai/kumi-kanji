import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

let needRefresh = false
const listeners = new Set<() => void>()
let updateSW: ((reload?: boolean) => Promise<void>) | undefined

export function initUpdates() {
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      needRefresh = true
      listeners.forEach((l) => l())
    },
  })
}

export function applyUpdate() {
  return updateSW?.(true)
}

export function useUpdateAvailable() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => needRefresh,
  )
}
