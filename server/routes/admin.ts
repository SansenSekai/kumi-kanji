import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type {
  AdminInvite,
  AdminOverview,
  AdminProgressCard,
  AdminProgressConfusion,
  AdminProgressLog,
  AdminReport,
  AdminUser,
  AdminUserProgress,
  ReportKind,
} from '../../shared/protocol.ts'
import { setAppSetting } from '../db.ts'
import { HttpError, parse, requireAdmin } from '../http.ts'
import { formatInviteCode, generateInviteCode, generatePassword, hashPassword } from '../security.ts'
import { maxUsers, registrationOpen } from '../session.ts'
import { passwordSchema } from './auth.ts'

/** How far back the progress view reads answers, and the most it returns. */
const PROGRESS_LOG_DAYS = 120
const PROGRESS_LOG_LIMIT = 20000

const idParams = z.object({ id: z.coerce.number().int().positive() })
const patchUser = z.object({
  disabled: z.boolean().optional(),
  password: passwordSchema.optional(),
})
const createInvite = z.object({
  note: z.string().trim().max(100).default(''),
  maxUses: z.number().int().min(1).max(1000).default(1),
  /** days until the code expires, null for never */
  expiresInDays: z.number().int().min(1).max(365).nullable().default(null),
})
const settingsBody = z.object({
  registrationOpen: z.boolean().optional(),
  maxUsers: z.number().int().min(1).max(100000).optional(),
})

interface InviteRow {
  id: number
  code: string
  note: string
  max_uses: number
  used_count: number
  expires_at: number | null
  revoked_at: number | null
  created_at: number
}

const toInvite = (r: InviteRow): AdminInvite => ({
  id: r.id,
  code: formatInviteCode(r.code),
  note: r.note,
  maxUses: r.max_uses,
  usedCount: r.used_count,
  expiresAt: r.expires_at,
  revokedAt: r.revoked_at,
  createdAt: r.created_at,
})

export const adminRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app
  app.addHook('preHandler', requireAdmin)

  app.get('/overview', async (): Promise<AdminOverview> => {
    const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n
    return {
      users: count('SELECT COUNT(*) AS n FROM users'),
      activeWeek: count('SELECT COUNT(*) AS n FROM users WHERE last_seen_at > ?', Date.now() - 7 * 86400000),
      cards: count("SELECT COUNT(*) AS n FROM records WHERE kind = 'card'"),
      logs: count('SELECT COUNT(*) AS n FROM logs'),
      registrationOpen: registrationOpen(db),
      maxUsers: maxUsers(db, config),
      openReports: count("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
      version: config.version,
    }
  })

  app.put('/settings', async (req) => {
    const body = parse(settingsBody, req.body)
    if (body.registrationOpen !== undefined) setAppSetting(db, 'registration_open', body.registrationOpen ? '1' : '0')
    if (body.maxUsers !== undefined) setAppSetting(db, 'max_users', String(body.maxUsers))
    return { registrationOpen: registrationOpen(db), maxUsers: maxUsers(db, config) }
  })

  app.get('/users', async (): Promise<{ users: AdminUser[] }> => {
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.created_at, u.last_seen_at, u.disabled_at,
           (SELECT COUNT(*) FROM records r WHERE r.user_id = u.id AND r.kind = 'card') AS cards,
           (SELECT COUNT(*) FROM logs l WHERE l.user_id = u.id) AS logs
         FROM users u ORDER BY u.created_at DESC`,
      )
      .all() as {
      id: number
      username: string
      role: 'user' | 'admin'
      created_at: number
      last_seen_at: number | null
      disabled_at: number | null
      cards: number
      logs: number
    }[]
    return {
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        role: r.role,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        disabledAt: r.disabled_at,
        cards: r.cards,
        logs: r.logs,
      })),
    }
  })

  // Read-only learner metrics for the admin. Aggregation is done in the browser from this compact data
  // (it needs the kanji list for levels, which the server does not load).
  app.get('/users/:id/progress', async (req): Promise<AdminUserProgress> => {
    const { id } = parse(idParams, req.params)
    const user = db.prepare('SELECT id, username, role, created_at, last_seen_at FROM users WHERE id = ?').get(id) as
      | { id: number; username: string; role: 'user' | 'admin'; created_at: number; last_seen_at: number | null }
      | undefined
    if (!user) throw new HttpError(404, 'not_found', 'Пользователь не найден')

    const records = (kind: string) =>
      db.prepare('SELECT key, data FROM records WHERE user_id = ? AND kind = ?').all(id, kind) as { key: string; data: string }[]
    const json = (s: string): Record<string, unknown> => {
      try {
        const v: unknown = JSON.parse(s)
        return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
      } catch {
        return {}
      }
    }
    const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
    const time = (v: unknown): number | null => {
      const t = typeof v === 'string' || typeof v === 'number' ? +new Date(v) : NaN
      return Number.isFinite(t) ? t : null
    }

    const cards: AdminProgressCard[] = records('card').map((r) => {
      const d = json(r.data)
      return {
        id: r.key,
        state: num(d.state),
        stability: num(d.stability),
        difficulty: num(d.difficulty),
        reps: num(d.reps),
        lapses: num(d.lapses),
        due: time(d.due),
        learnedAt: num(d.learnedAt),
      }
    })

    const confusions: AdminProgressConfusion[] = records('confusion').map((r) => {
      const d = json(r.data)
      return { target: String(d.target ?? ''), chosen: String(d.chosen ?? ''), count: num(d.count), last: num(d.last) }
    })

    const settings = records('setting').find((r) => r.key === 'settings')
    const level = settings ? json(settings.data).startLevel : undefined
    // 3 was a start level of the N3 book, which now belongs to N4 (the course has no N3)
    const startLevel = level === 4 || level === 3 ? 4 : 5

    const logsFrom = Date.now() - PROGRESS_LOG_DAYS * 86400000
    const logRows = db
      .prepare('SELECT ts, data FROM logs WHERE user_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?')
      .all(id, logsFrom, PROGRESS_LOG_LIMIT) as { ts: number; data: string }[]
    const logs: AdminProgressLog[] = logRows
      .reverse()
      .map((l) => {
        const d = json(l.data)
        return { ts: l.ts, item: String(d.item ?? ''), exercise: String(d.exercise ?? ''), correct: d.correct === true, rating: num(d.rating) }
      })
      .filter((l) => l.item)
    const totals = db.prepare('SELECT COUNT(*) AS n, MIN(ts) AS first FROM logs WHERE user_id = ?').get(id) as { n: number; first: number | null }

    return {
      user: { id: user.id, username: user.username, role: user.role, createdAt: user.created_at, lastSeenAt: user.last_seen_at },
      startLevel,
      cards,
      logs,
      logsFrom,
      logsTotal: totals.n,
      firstLogAt: totals.first,
      confusions,
    }
  })

  function targetUser(id: number) {
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as { id: number; role: 'user' | 'admin' } | undefined
    if (!user) throw new HttpError(404, 'not_found', 'Пользователь не найден')
    if (user.role === 'admin') throw new HttpError(400, 'admin_protected', 'Нельзя изменить администратора')
    return user
  }

  app.patch('/users/:id', async (req) => {
    const { id } = parse(idParams, req.params)
    const body = parse(patchUser, req.body)
    targetUser(id)
    const passHash = body.password ? await hashPassword(body.password) : null
    db.transaction(() => {
      if (body.disabled !== undefined) {
        db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(body.disabled ? Date.now() : null, id)
        if (body.disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
      }
      if (passHash) {
        db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(passHash, id)
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
      }
    })()
    return { ok: true }
  })

  // Sets a random temporary password and returns it once. The user is signed out on every device.
  app.post('/users/:id/reset-password', async (req): Promise<{ password: string }> => {
    const { id } = parse(idParams, req.params)
    targetUser(id)
    const password = generatePassword()
    const passHash = await hashPassword(password)
    db.transaction(() => {
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(passHash, id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
    })()
    return { password }
  })

  app.delete('/users/:id', async (req) => {
    const { id } = parse(idParams, req.params)
    targetUser(id)
    db.prepare('DELETE FROM users WHERE id = ?').run(id)
    return { ok: true }
  })

  app.get('/invites', async (): Promise<{ invites: AdminInvite[] }> => {
    const rows = db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all() as InviteRow[]
    return { invites: rows.map(toInvite) }
  })

  app.post('/invites', async (req): Promise<{ invite: AdminInvite }> => {
    const body = parse(createInvite, req.body)
    const now = Date.now()
    const expiresAt = body.expiresInDays ? now + body.expiresInDays * 86400000 : null
    const code = generateInviteCode()
    const info = db
      .prepare('INSERT INTO invites (code, note, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(code, body.note, body.maxUses, expiresAt, now)
    const row = db.prepare('SELECT * FROM invites WHERE id = ?').get(Number(info.lastInsertRowid)) as InviteRow
    return { invite: toInvite(row) }
  })

  app.delete('/invites/:id', async (req) => {
    const { id } = parse(idParams, req.params)
    const info = db.prepare('UPDATE invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?').run(Date.now(), id)
    if (info.changes === 0) throw new HttpError(404, 'not_found', 'Приглашение не найдено')
    return { ok: true }
  })

  app.get('/reports', async (req): Promise<{ reports: AdminReport[] }> => {
    const { status } = parse(z.object({ status: z.enum(['open', 'resolved', 'all']).default('open') }), req.query)
    const rows = db
      .prepare(`SELECT * FROM reports ${status === 'all' ? '' : 'WHERE status = ?'} ORDER BY created_at DESC LIMIT 500`)
      .all(...(status === 'all' ? [] : [status])) as {
      id: number
      username: string
      subject: string
      kind: ReportKind
      message: string
      status: 'open' | 'resolved'
      created_at: number
      resolved_at: number | null
    }[]
    return {
      reports: rows.map((r) => ({
        id: r.id,
        username: r.username,
        subject: r.subject,
        kind: r.kind,
        message: r.message,
        status: r.status,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
      })),
    }
  })

  app.patch('/reports/:id', async (req) => {
    const { id } = parse(idParams, req.params)
    const { status } = parse(z.object({ status: z.enum(['open', 'resolved']) }), req.body)
    const info = db.prepare('UPDATE reports SET status = ?, resolved_at = ? WHERE id = ?').run(status, status === 'resolved' ? Date.now() : null, id)
    if (info.changes === 0) throw new HttpError(404, 'not_found', 'Сообщение не найдено')
    return { ok: true }
  })

  app.delete('/reports/:id', async (req) => {
    const { id } = parse(idParams, req.params)
    db.prepare('DELETE FROM reports WHERE id = ?').run(id)
    return { ok: true }
  })
}
