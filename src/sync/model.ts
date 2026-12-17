/** Pure conversion and merge rules for synced rows (no IndexedDB access, so it can be unit tested). */
import type { SyncLog, SyncRecord } from '../../shared/protocol'
import type { CardRow, ConfusionRow, LogRow, SettingRow } from '../db/db'

const DATE_FIELDS = ['due', 'last_review'] as const

export function cardToRecord(c: CardRow): SyncRecord {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, dirty, updatedAt, ...data } = c
  return { kind: 'card', key: id, data, updatedAt: updatedAt ?? 0 }
}

export function recordToCard(r: SyncRecord): CardRow {
  const data = { ...(r.data as Record<string, unknown>) }
  for (const f of DATE_FIELDS) if (data[f] != null) data[f] = new Date(data[f] as string)
  return { ...(data as unknown as CardRow), id: r.key as CardRow['id'], updatedAt: r.updatedAt, dirty: 0 }
}

export function confusionToRecord(c: ConfusionRow): SyncRecord {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, dirty, updatedAt, ...data } = c
  return { kind: 'confusion', key: id, data, updatedAt: updatedAt ?? 0 }
}

export function recordToConfusion(r: SyncRecord): ConfusionRow {
  return { ...(r.data as ConfusionRow), id: r.key, updatedAt: r.updatedAt, dirty: 0 }
}

export function settingToRecord(s: SettingRow): SyncRecord {
  return { kind: 'setting', key: s.key, data: s.value, updatedAt: s.updatedAt ?? 0 }
}

export function recordToSetting(r: SyncRecord): SettingRow {
  return { key: r.key, value: r.data, updatedAt: r.updatedAt, dirty: 0 }
}

export function logToSync(l: LogRow): SyncLog {
  return {
    uid: l.uid!,
    ts: l.ts,
    data: { item: l.item, exercise: l.exercise, correct: l.correct, rating: l.rating },
  }
}

export function syncToLog(l: SyncLog): LogRow {
  const d = l.data as Pick<LogRow, 'item' | 'exercise' | 'correct' | 'rating'>
  return { uid: l.uid, ts: l.ts, updatedAt: l.ts, dirty: 0, item: d.item, exercise: d.exercise, correct: d.correct, rating: d.rating }
}

/** Last write wins. An equal timestamp keeps the local row (it already holds the same change). */
export function shouldApply(local: { updatedAt?: number } | undefined, incomingUpdatedAt: number): boolean {
  if (!local) return true
  return (local.updatedAt ?? 0) < incomingUpdatedAt
}
