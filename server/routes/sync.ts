import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PullResponse, PushResponse, SyncLog, SyncRecord } from '../../shared/protocol.ts'
import type { Db } from '../db.ts'
import { HttpError, parse, requireUser } from '../http.ts'

const MAX_ITEMS = 20000
const MAX_CLOCK_SKEW = 60 * 1000

const recordSchema = z.object({
  kind: z.enum(['card', 'confusion', 'setting']),
  key: z.string().min(1).max(200),
  data: z.unknown(),
  updatedAt: z.number().int().nonnegative(),
})
const logSchema = z.object({
  uid: z.string().min(8).max(64),
  ts: z.number().int().nonnegative(),
  data: z.unknown(),
})
const pushBody = z.object({
  epoch: z.number().int().nullable(),
  records: z.array(recordSchema).max(MAX_ITEMS),
  logs: z.array(logSchema).max(MAX_ITEMS),
})
const replaceBody = z.object({
  records: z.array(recordSchema).max(MAX_ITEMS),
  logs: z.array(logSchema).max(MAX_ITEMS),
})
const pullQuery = z.object({
  since: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(5000).default(2000),
})

interface Counters {
  rev: number
  epoch: number
}

function counters(db: Db, userId: number): Counters {
  return db.prepare('SELECT sync_rev AS rev, sync_epoch AS epoch FROM users WHERE id = ?').get(userId) as Counters
}

function applyRecords(db: Db, userId: number, state: Counters, records: SyncRecord[], logs: SyncLog[]) {
  const now = Date.now()
  const getRecord = db.prepare('SELECT updated_at FROM records WHERE user_id = ? AND kind = ? AND key = ?')
  const putRecord = db.prepare(
    `INSERT INTO records (user_id, kind, key, data, updated_at, rev) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, kind, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, rev = excluded.rev`,
  )
  const putLog = db.prepare('INSERT OR IGNORE INTO logs (user_id, uid, ts, data, rev) VALUES (?, ?, ?, ?, ?)')
  for (const r of records) {
    const updatedAt = Math.min(r.updatedAt, now + MAX_CLOCK_SKEW)
    const existing = getRecord.get(userId, r.kind, r.key) as { updated_at: number } | undefined
    if (existing && existing.updated_at >= updatedAt) continue
    putRecord.run(userId, r.kind, r.key, JSON.stringify(r.data ?? null), updatedAt, ++state.rev)
  }
  for (const l of logs) putLog.run(userId, l.uid, l.ts, JSON.stringify(l.data ?? null), ++state.rev)
}

export const syncRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app
  app.addHook('preHandler', requireUser)

  const bigBody = { bodyLimit: 16 * 1024 * 1024 }

  app.get('/pull', async (req): Promise<PullResponse> => {
    const { since, limit } = parse(pullQuery, req.query)
    const userId = req.user!.id
    const state = counters(db, userId)
    const recs = db
      .prepare('SELECT kind, key, data, updated_at, rev FROM records WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?')
      .all(userId, since, limit + 1) as { kind: SyncRecord['kind']; key: string; data: string; updated_at: number; rev: number }[]
    const logs = db
      .prepare('SELECT uid, ts, data, rev FROM logs WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?')
      .all(userId, since, limit + 1) as { uid: string; ts: number; data: string; rev: number }[]

    const merged = [
      ...recs.map((r) => ({ rev: r.rev, rec: r })),
      ...logs.map((l) => ({ rev: l.rev, log: l })),
    ].sort((a, b) => a.rev - b.rev)
    const more = merged.length > limit
    const page = merged.slice(0, limit)

    return {
      epoch: state.epoch,
      rev: state.rev,
      cursor: more ? page[page.length - 1].rev : state.rev,
      more,
      records: page.flatMap((m) =>
        'rec' in m ? [{ kind: m.rec.kind, key: m.rec.key, data: JSON.parse(m.rec.data), updatedAt: m.rec.updated_at }] : [],
      ),
      logs: page.flatMap((m) => ('log' in m ? [{ uid: m.log.uid, ts: m.log.ts, data: JSON.parse(m.log.data) }] : [])),
    }
  })

  app.post('/push', { ...bigBody }, async (req): Promise<PushResponse> => {
    const body = parse(pushBody, req.body)
    const userId = req.user!.id
    return db.transaction(() => {
      const state = counters(db, userId)
      if (body.epoch !== null && body.epoch !== state.epoch) throw new HttpError(409, 'epoch_changed', 'Прогресс был сброшен или заменён на другом устройстве')
      applyRecords(db, userId, state, body.records, body.logs)
      db.prepare('UPDATE users SET sync_rev = ? WHERE id = ?').run(state.rev, userId)
      return { epoch: state.epoch, rev: state.rev }
    })()
  })

  /** Wipes all server side progress of the user and stores the given data (import, reset). */
  app.post('/replace', { ...bigBody }, async (req): Promise<PushResponse> => {
    const body = parse(replaceBody, req.body)
    const userId = req.user!.id
    return db.transaction(() => {
      const state = counters(db, userId)
      db.prepare('DELETE FROM records WHERE user_id = ?').run(userId)
      db.prepare('DELETE FROM logs WHERE user_id = ?').run(userId)
      state.epoch += 1
      applyRecords(db, userId, state, body.records, body.logs)
      db.prepare('UPDATE users SET sync_rev = ?, sync_epoch = ? WHERE id = ?').run(state.rev, state.epoch, userId)
      return { epoch: state.epoch, rev: state.rev }
    })()
  })
}
