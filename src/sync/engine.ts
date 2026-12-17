import { useSyncExternalStore } from 'react'
import type { PublicUser, PullResponse, PushResponse, SyncLog, SyncRecord } from '../../shared/protocol'
import { api, ApiError, NetworkError } from '../auth/api'
import { db, getMeta, setMeta, setWriteListener, syncTransaction } from '../db/db'
import {
  cardToRecord,
  confusionToRecord,
  logToSync,
  recordToCard,
  recordToConfusion,
  recordToSetting,
  settingToRecord,
  shouldApply,
  syncToLog,
} from './model'

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error'
export interface SyncStatus {
  state: SyncState
  lastSync: number | null
  error: string | null
}

let status: SyncStatus = { state: 'idle', lastSync: null, error: null }
const listeners = new Set<() => void>()

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch }
  listeners.forEach((l) => l())
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => status,
  )
}

let onUnauthorized: (() => void) | undefined
export function setUnauthorizedHandler(fn: (() => void) | undefined) {
  onUnauthorized = fn
}

/* ---- local helpers ---- */

export async function wipeProgress() {
  await syncTransaction(async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear(), db.settings.clear()])
  })
}

/** Removes every trace of the signed in user from this device. */
export async function wipeAll() {
  await wipeProgress()
  await db.meta.clear()
}

export async function countUnsynced(): Promise<number> {
  const counts = await Promise.all([db.cards, db.logs, db.confusions, db.settings].map((t) => t.where('dirty').equals(1).count()))
  return counts.reduce((a, b) => a + b, 0)
}

/**
 * Decides what to do with the data already on this device when `user` signs in.
 * Returns false if sign-in must be aborted.
 */
export async function bindAccount(user: PublicUser): Promise<void> {
  const owner = await getMeta<number>('owner')
  if (owner === user.id) return
  if (owner === undefined) {
    // data from before accounts existed (or a fresh device)
    const hasData = (await db.cards.count()) + (await db.logs.count()) > 0
    if (hasData) {
      const adopt = confirm(
        `На этом устройстве уже есть прогресс, сделанный без аккаунта.\n\nПривязать его к аккаунту «${user.username}»?\n\nОК — объединить с аккаунтом, Отмена — удалить его с этого устройства.`,
      )
      if (adopt) {
        await syncTransaction(async () => {
          await db.cards.toCollection().modify({ dirty: 1 })
          await db.logs.toCollection().modify({ dirty: 1 })
          await db.confusions.toCollection().modify({ dirty: 1 })
          await db.settings.toCollection().modify({ dirty: 1 })
        })
      } else {
        await wipeAll()
      }
    }
  } else {
    // another account used this device before
    await wipeAll()
  }
  await db.meta.bulkPut([
    { key: 'owner', value: user.id },
    { key: 'cursor', value: 0 },
    { key: 'epoch', value: null },
  ])
}

/* ---- the sync cycle ---- */

async function handleEpochChange(serverEpoch: number) {
  await wipeProgress()
  await db.meta.bulkPut([
    { key: 'cursor', value: 0 },
    { key: 'epoch', value: serverEpoch },
  ])
}

async function push() {
  for (let round = 0; round < 100; round++) {
    const [cards, confusions, settings, logs] = await Promise.all([
      db.cards.where('dirty').equals(1).toArray(),
      db.confusions.where('dirty').equals(1).toArray(),
      db.settings.where('dirty').equals(1).toArray(),
      db.logs.where('dirty').equals(1).limit(2000).toArray(),
    ])
    if (cards.length + confusions.length + settings.length + logs.length === 0) return

    const records: SyncRecord[] = [...cards.map(cardToRecord), ...confusions.map(confusionToRecord), ...settings.map(settingToRecord)]
    const syncLogs: SyncLog[] = logs.map(logToSync)
    const epoch = (await getMeta<number | null>('epoch')) ?? null

    let res: PushResponse
    try {
      res = await api<PushResponse>('POST', '/sync/push', { epoch, records, logs: syncLogs })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'epoch_changed') {
        // progress was replaced on another device: take the server version
        const pull = await api<PullResponse>('GET', '/sync/pull?since=0&limit=1')
        await handleEpochChange(pull.epoch)
        return
      }
      throw e
    }

    await syncTransaction(async () => {
      for (const c of cards) {
        const cur = await db.cards.get(c.id)
        if (cur && cur.updatedAt === c.updatedAt) await db.cards.update(c.id, { dirty: 0 })
      }
      for (const c of confusions) {
        const cur = await db.confusions.get(c.id)
        if (cur && cur.updatedAt === c.updatedAt) await db.confusions.update(c.id, { dirty: 0 })
      }
      for (const s of settings) {
        const cur = await db.settings.get(s.key)
        if (cur && cur.updatedAt === s.updatedAt) await db.settings.update(s.key, { dirty: 0 })
      }
      await db.logs.where('uid').anyOf(logs.map((l) => l.uid!)).modify({ dirty: 0 })
      if (epoch === null) await setMeta('epoch', res.epoch)
    })
  }
}

async function applyPage(page: PullResponse) {
  const byKind = (kind: SyncRecord['kind']) => page.records.filter((r) => r.kind === kind)
  await syncTransaction(async () => {
    const cards = byKind('card')
    const localCards = await db.cards.bulkGet(cards.map((r) => r.key as never))
    await db.cards.bulkPut(cards.filter((r, i) => shouldApply(localCards[i], r.updatedAt)).map(recordToCard))

    const confusions = byKind('confusion')
    const localConf = await db.confusions.bulkGet(confusions.map((r) => r.key))
    await db.confusions.bulkPut(confusions.filter((r, i) => shouldApply(localConf[i], r.updatedAt)).map(recordToConfusion))

    const settings = byKind('setting')
    const localSettings = await db.settings.bulkGet(settings.map((r) => r.key))
    await db.settings.bulkPut(settings.filter((r, i) => shouldApply(localSettings[i], r.updatedAt)).map(recordToSetting))

    if (page.logs.length) {
      const have = new Set((await db.logs.where('uid').anyOf(page.logs.map((l) => l.uid)).toArray()).map((l) => l.uid))
      await db.logs.bulkAdd(page.logs.filter((l) => !have.has(l.uid)).map(syncToLog))
    }
  })
}

async function pull() {
  for (let round = 0; round < 1000; round++) {
    const cursor = (await getMeta<number>('cursor')) ?? 0
    const page = await api<PullResponse>('GET', `/sync/pull?since=${cursor}`)
    const epoch = (await getMeta<number | null>('epoch')) ?? null
    if (epoch !== null && epoch !== page.epoch) {
      await handleEpochChange(page.epoch)
      continue
    }
    if (epoch === null) await setMeta('epoch', page.epoch)
    await applyPage(page)
    await setMeta('cursor', page.cursor)
    if (!page.more) return
  }
}

let enabled = false
let running: Promise<void> | null = null
let again = false

async function cycle() {
  setStatus({ state: 'syncing', error: null })
  try {
    await push()
    await pull()
    setStatus({ state: 'idle', lastSync: Date.now(), error: null })
  } catch (e) {
    if (e instanceof NetworkError) setStatus({ state: 'offline' })
    else if (e instanceof ApiError && e.status === 401) {
      setStatus({ state: 'error', error: 'Сессия истекла' })
      onUnauthorized?.()
    } else setStatus({ state: 'error', error: (e as Error).message })
  }
}

export function syncNow(): Promise<void> {
  if (!enabled) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await cycle()
    } while (again && enabled)
  })().finally(() => {
    running = null
  })
  return running
}

/** Replaces the server copy of the user's progress (import from a file, reset). */
export async function replaceOnServer(records: SyncRecord[], logs: SyncLog[]) {
  const res = await api<PushResponse>('POST', '/sync/replace', { records, logs })
  await db.meta.bulkPut([
    { key: 'epoch', value: res.epoch },
    { key: 'cursor', value: res.rev },
  ])
}

export async function allRecords(): Promise<{ records: SyncRecord[]; logs: SyncLog[] }> {
  const [cards, confusions, settings, logs] = await Promise.all([db.cards.toArray(), db.confusions.toArray(), db.settings.toArray(), db.logs.toArray()])
  return {
    records: [...cards.map(cardToRecord), ...confusions.map(confusionToRecord), ...settings.map(settingToRecord)],
    logs: logs.map(logToSync),
  }
}

/* ---- triggers ---- */

let debounce: ReturnType<typeof setTimeout> | undefined
let interval: ReturnType<typeof setInterval> | undefined

const onOnline = () => void syncNow()
const onVisible = () => {
  if (document.visibilityState === 'visible') void syncNow()
}
const onOffline = () => setStatus({ state: 'offline' })

export function startSync() {
  if (enabled) return
  enabled = true
  setWriteListener(() => {
    clearTimeout(debounce)
    debounce = setTimeout(() => void syncNow(), 3000)
  })
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
  interval = setInterval(onVisible, 60_000)
  void syncNow()
}

export function stopSync() {
  enabled = false
  setWriteListener(undefined)
  clearTimeout(debounce)
  clearInterval(interval)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  document.removeEventListener('visibilitychange', onVisible)
  setStatus({ state: 'idle', error: null })
}
