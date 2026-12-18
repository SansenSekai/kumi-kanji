import { useSyncExternalStore } from 'react'

/** Chrome/Edge fire this once, early; it has to be caught at startup and kept until the user taps "Установить". */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'kk.installDismissedAt'
const SNOOZE_MS = 14 * 24 * 3600 * 1000

let deferred: InstallPromptEvent | null = null
let installed = false
let snoozedUntil = readSnooze()
const listeners = new Set<() => void>()
let snapshot = compute()

function readSnooze(): number {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0)
    return at ? at + SNOOZE_MS : 0
  } catch {
    return 0
  }
}

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent)
}

export type InstallHint = 'prompt' | 'ios' | null

function compute(): InstallHint {
  if (installed || isStandalone() || Date.now() < snoozedUntil) return null
  if (deferred) return 'prompt'
  return isIos() ? 'ios' : null
}

function emit() {
  snapshot = compute()
  listeners.forEach((l) => l())
}

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    emit()
  })
}

export async function installApp() {
  if (!deferred) return
  const ev = deferred
  deferred = null
  await ev.prompt()
  const { outcome } = await ev.userChoice
  if (outcome === 'dismissed') snooze()
  else emit()
}

export function snooze() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
  } catch {
    /* private mode: the hint just comes back next time */
  }
  snoozedUntil = readSnooze()
  emit()
}

export function useInstallHint(): InstallHint {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => snapshot,
  )
}
