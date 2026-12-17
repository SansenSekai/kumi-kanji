import { db, type CardRow, type ConfusionRow, type LogRow, type SettingRow } from './db'
import { syncTransaction, uuid } from './db'
import { cardToRecord, confusionToRecord, logToSync, settingToRecord } from '../sync/model'
import { NetworkError } from '../auth/api'
import { replaceOnServer } from '../sync/engine'
import type { Store } from '../data/store'
import { itemsBeforeLevel, type StartLevel } from '../learning/curriculum'
import { assumedKnownCard } from '../learning/srs'
import { DEFAULT_SETTINGS } from '../learning/settings'

const FORMAT = 'kanji-progress'

type Stripped<T> = Omit<T, 'dirty' | 'updatedAt'>

function strip<T extends { dirty?: unknown; updatedAt?: unknown }>(row: T): Stripped<T> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { dirty, updatedAt, ...rest } = row
  return rest
}

export async function exportProgress(): Promise<Blob> {
  const data = {
    format: FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: (await db.cards.toArray()).map(strip),
    logs: (await db.logs.toArray()).map(strip),
    confusions: (await db.confusions.toArray()).map(strip),
    settings: (await db.settings.toArray()).map(strip),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

/** Replaces all progress (on this device and on the server) with the contents of an exported file. */
export async function importProgress(file: File) {
  const data = JSON.parse(await file.text())
  if (data.format !== FORMAT) throw new Error('Это не файл прогресса этого приложения')
  const now = Date.now()
  const cards: CardRow[] = data.cards.map((c: CardRow) => ({
    ...c,
    due: new Date(c.due),
    last_review: c.last_review ? new Date(c.last_review) : undefined,
    updatedAt: now,
    dirty: 0,
  }))
  const logs: LogRow[] = data.logs.map((l: LogRow) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, ...rest } = l
    return { ...rest, uid: l.uid ?? uuid(), updatedAt: l.ts, dirty: 0 }
  })
  const confusions: ConfusionRow[] = data.confusions.map((c: ConfusionRow) => ({ ...c, updatedAt: now, dirty: 0 }))
  const settings: SettingRow[] = data.settings.map((s: SettingRow) => ({ ...s, updatedAt: now, dirty: 0 }))

  await replaceServer([...cards.map(cardToRecord), ...confusions.map(confusionToRecord), ...settings.map(settingToRecord)], logs.map(logToSync))
  await syncTransaction(async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear(), db.settings.clear()])
    await db.cards.bulkPut(cards)
    await db.logs.bulkAdd(logs)
    await db.confusions.bulkPut(confusions)
    await db.settings.bulkPut(settings)
  })
}

export async function resetProgress() {
  const settings = await db.settings.toArray()
  await replaceServer(settings.map(settingToRecord), [])
  await syncTransaction(async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear()])
  })
}

/**
 * Deletes all progress (here and on the server) and marks everything below `level` as known.
 * Settings are kept; the chosen level is stored in them.
 */
export async function setStartLevel(store: Store, level: StartLevel) {
  const now = Date.now()
  const cards = itemsBeforeLevel(store, level).map((id) => assumedKnownCard(id, new Date(now)))
  const rows = await db.settings.toArray()
  const current = rows.find((r) => r.key === 'settings')
  const settings: SettingRow = {
    key: 'settings',
    value: { ...DEFAULT_SETTINGS, ...(current?.value as object | undefined), startLevel: level },
    updatedAt: now,
    dirty: 0,
  }
  const kept = [...rows.filter((r) => r.key !== 'settings'), settings]
  await replaceServer([...cards.map(cardToRecord), ...kept.map(settingToRecord)], [])
  await syncTransaction(async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear()])
    await db.cards.bulkPut(cards)
    await db.settings.bulkPut(kept)
  })
}

async function replaceServer(...args: Parameters<typeof replaceOnServer>) {
  try {
    await replaceOnServer(...args)
  } catch (e) {
    if (e instanceof NetworkError) throw new Error('Нужно подключение к серверу: прогресс хранится в аккаунте')
    throw e
  }
}
