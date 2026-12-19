import Dexie, { type EntityTable, type Table } from 'dexie'
import type { Card } from 'ts-fsrs'

export type ItemType = 'k' | 'r' | 'w'
/** `k:休`, `r:亻`, `w:12` */
export type ItemId = `${ItemType}:${string}`

/** Bookkeeping added to rows that are synchronised with the server. */
export interface Syncable {
  /** ms timestamp of the last local change, used for last-write-wins merging */
  updatedAt?: number
  /** 1 while the row has changes the server has not seen yet */
  dirty?: 0 | 1
}

export interface CardRow extends Card, Syncable {
  id: ItemId
  type: ItemType
  learnedAt: number
}

export type ExerciseKind = 'gap' | 'stroke' | 'assemble' | 'word' | 'lookalike' | 'lesson'

export interface LogRow extends Syncable {
  id?: number
  /** global id used to deduplicate on the server */
  uid?: string
  item: ItemId
  exercise: ExerciseKind
  correct: boolean
  rating: number
  ts: number
}

/** A wrong answer: user picked `chosen` while `target` was expected. */
export interface ConfusionRow extends Syncable {
  id: string
  target: string
  chosen: string
  count: number
  last: number
}

export interface SettingRow extends Syncable {
  key: string
  value: unknown
}

export interface MetaRow {
  key: string
  value: unknown
}

export const db = new Dexie('kanji') as Dexie & {
  cards: EntityTable<CardRow, 'id'>
  logs: EntityTable<LogRow, 'id'>
  confusions: EntityTable<ConfusionRow, 'id'>
  settings: EntityTable<SettingRow, 'key'>
  /** sync bookkeeping: owner (user id), cursor, epoch */
  meta: EntityTable<MetaRow, 'key'>
}

db.version(1).stores({
  cards: 'id, type, due, learnedAt',
  logs: '++id, item, ts',
  confusions: 'id, target, chosen',
  settings: 'key',
})

db.version(2)
  .stores({
    cards: 'id, type, due, learnedAt, dirty',
    logs: '++id, item, ts, uid, dirty',
    confusions: 'id, target, chosen, dirty',
    settings: 'key, dirty',
    meta: 'key',
  })
  .upgrade(async (tx) => {
    markAsSync(tx)
    await tx.table('cards').toCollection().modify((c: CardRow) => {
      c.updatedAt = c.last_review ? +new Date(c.last_review) : (c.learnedAt ?? Date.now())
      c.dirty = 0
    })
    await tx.table('logs').toCollection().modify((l: LogRow) => {
      l.uid ??= uuid()
      l.updatedAt = l.ts
      l.dirty = 0
    })
    await tx.table('confusions').toCollection().modify((c: ConfusionRow) => {
      c.updatedAt = c.last ?? Date.now()
      c.dirty = 0
    })
    await tx.table('settings').toCollection().modify((s: SettingRow) => {
      s.updatedAt = Date.now()
      s.dirty = 0
    })
  })

/* ---- change tracking ----
 * Writes made by the app (lessons, reviews, settings) are stamped and flagged `dirty` by hooks, so none of the
 * code that writes progress needs to know about syncing. Writes made by the sync engine itself run in a
 * transaction flagged with `isSync` and are left alone. */

interface FlaggedTransaction {
  isSync?: boolean
}

function markAsSync(tx: unknown) {
  ;(tx as FlaggedTransaction).isSync = true
}

function isSyncWrite(): boolean {
  return Boolean((Dexie.currentTransaction as unknown as FlaggedTransaction | null)?.isSync)
}

let writeListener: (() => void) | undefined
/** Called after every local (non-sync) write; the sync engine uses it to schedule a push. */
export function setWriteListener(fn: (() => void) | undefined) {
  writeListener = fn
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function track<T extends Syncable>(table: Table<T, any, any>) {
  table.hook('creating', (_key: unknown, obj: T) => {
    if (isSyncWrite()) return
    obj.updatedAt = Date.now()
    obj.dirty = 1
    writeListener?.()
  })
  table.hook('updating', () => {
    if (isSyncWrite()) return
    writeListener?.()
    return { updatedAt: Date.now(), dirty: 1 }
  })
}

track<CardRow>(db.cards)
track<ConfusionRow>(db.confusions)
track<SettingRow>(db.settings)
db.logs.hook('creating', (_key, obj) => {
  if (isSyncWrite()) return
  obj.uid ??= uuid()
  obj.updatedAt = obj.ts
  obj.dirty = 1
  writeListener?.()
})

/** `crypto.randomUUID` only exists in secure contexts (https, localhost); getRandomValues works everywhere. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Runs `fn` in a transaction whose writes are not treated as local changes. */
export function syncTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return db.transaction('rw', [db.cards, db.logs, db.confusions, db.settings, db.meta], async () => {
    markAsSync(Dexie.currentTransaction)
    return fn()
  })
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  return ((await db.settings.get(key))?.value as T) ?? fallback
}

export function setSetting(key: string, value: unknown) {
  return db.settings.put({ key, value })
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined
}

export function setMeta(key: string, value: unknown) {
  return db.meta.put({ key, value })
}
