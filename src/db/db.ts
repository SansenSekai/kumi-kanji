import Dexie, { type EntityTable } from 'dexie'
import type { Card } from 'ts-fsrs'

export type ItemType = 'k' | 'r' | 'w'
/** `k:休`, `r:亻`, `w:12` */
export type ItemId = `${ItemType}:${string}`

export interface CardRow extends Card {
  id: ItemId
  type: ItemType
  learnedAt: number
}

export type ExerciseKind = 'gap' | 'stroke' | 'assemble' | 'lookalike' | 'lesson'

export interface LogRow {
  id?: number
  item: ItemId
  exercise: ExerciseKind
  correct: boolean
  rating: number
  ts: number
}

/** A wrong answer: user picked `chosen` while `target` was expected. */
export interface ConfusionRow {
  id: string
  target: string
  chosen: string
  count: number
  last: number
}

export interface SettingRow {
  key: string
  value: unknown
}

export const db = new Dexie('kanji') as Dexie & {
  cards: EntityTable<CardRow, 'id'>
  logs: EntityTable<LogRow, 'id'>
  confusions: EntityTable<ConfusionRow, 'id'>
  settings: EntityTable<SettingRow, 'key'>
}

db.version(1).stores({
  cards: 'id, type, due, learnedAt',
  logs: '++id, item, ts',
  confusions: 'id, target, chosen',
  settings: 'key',
})

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  return ((await db.settings.get(key))?.value as T) ?? fallback
}

export function setSetting(key: string, value: unknown) {
  return db.settings.put({ key, value })
}
