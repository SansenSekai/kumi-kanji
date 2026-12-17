import { db, type CardRow } from './db'

const FORMAT = 'kanji-progress'

export async function exportProgress(): Promise<Blob> {
  const data = {
    format: FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: await db.cards.toArray(),
    logs: await db.logs.toArray(),
    confusions: await db.confusions.toArray(),
    settings: await db.settings.toArray(),
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

/** Replaces all progress with the contents of an exported file. */
export async function importProgress(file: File) {
  const data = JSON.parse(await file.text())
  if (data.format !== FORMAT) throw new Error('Это не файл прогресса этого приложения')
  const cards: CardRow[] = data.cards.map((c: CardRow) => ({
    ...c,
    due: new Date(c.due),
    last_review: c.last_review ? new Date(c.last_review) : undefined,
  }))
  await db.transaction('rw', [db.cards, db.logs, db.confusions, db.settings], async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear(), db.settings.clear()])
    await db.cards.bulkPut(cards)
    await db.logs.bulkPut(data.logs)
    await db.confusions.bulkPut(data.confusions)
    await db.settings.bulkPut(data.settings)
  })
}

export async function resetProgress() {
  await db.transaction('rw', [db.cards, db.logs, db.confusions], async () => {
    await Promise.all([db.cards.clear(), db.logs.clear(), db.confusions.clear()])
  })
}
