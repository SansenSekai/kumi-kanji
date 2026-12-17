import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PublicUser } from '../../shared/protocol.ts'
import { HttpError, parse, requireUser } from '../http.ts'
import { hashPassword, normalizeInviteCode, verifyDummy, verifyPassword } from '../security.ts'
import { COOKIE, createSession, maxUsers, registrationOpen, setSessionCookie } from '../session.ts'

export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}_.-]{3,32}$/u, 'username')
export const passwordSchema = z.string().min(8).max(128)

const registerBody = z.object({
  username: usernameSchema,
  password: passwordSchema,
  inviteCode: z.string().min(1).max(64),
})
const loginBody = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(128) })
const changeBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema })

interface UserRow {
  id: number
  username: string
  pass_hash: string
  role: 'user' | 'admin'
  email: string | null
  disabled_at: number | null
}

const publicUser = (u: { id: number; username: string; role: 'user' | 'admin'; email?: string | null }): PublicUser => ({
  id: u.id,
  username: u.username,
  role: u.role,
  email: u.email ?? null,
})

const usernameBody = z.object({ username: usernameSchema, password: z.string().min(1).max(128) })
// empty string clears the address
const emailBody = z.object({ email: z.union([z.literal(''), z.string().trim().toLowerCase().max(120).email()]) })

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app
  // ignored when the rate limit plugin is not registered (tests)
  const strict = { rateLimit: { max: 10, timeWindow: '1 minute' } }
  const registerLimit = { rateLimit: { max: 10, timeWindow: '10 minutes' } }

  app.get('/config', async () => ({ registrationOpen: registrationOpen(db) }))

  app.get('/me', async (req) => ({ user: req.user ? publicUser(req.user) : null }))

  app.post('/register', { config: registerLimit }, async (req, reply) => {
    const body = parse(registerBody, req.body)
    const code = normalizeInviteCode(body.inviteCode)
    const passHash = await hashPassword(body.password)

    const result = db.transaction((): { id: number } | { fail: HttpError } => {
      const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as
        | { id: number; max_uses: number; used_count: number; expires_at: number | null; revoked_at: number | null }
        | undefined
      const now = Date.now()
      const valid = invite && !invite.revoked_at && invite.used_count < invite.max_uses && (!invite.expires_at || invite.expires_at > now)
      if (!valid) return { fail: new HttpError(403, 'invalid_invite', 'Неверный или недействительный код приглашения') }
      if (!registrationOpen(db)) return { fail: new HttpError(403, 'registration_closed', 'Регистрация сейчас закрыта') }
      const total = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
      if (total >= maxUsers(db, config)) return { fail: new HttpError(403, 'registration_full', 'Достигнут лимит пользователей') }
      const taken = db.prepare('SELECT 1 FROM users WHERE username = ?').get(body.username)
      if (taken) return { fail: new HttpError(409, 'username_taken', 'Это имя уже занято') }
      const info = db
        .prepare("INSERT INTO users (username, pass_hash, role, created_at, last_seen_at, invite_id) VALUES (?, ?, 'user', ?, ?, ?)")
        .run(body.username, passHash, now, now, invite.id)
      db.prepare('UPDATE invites SET used_count = used_count + 1 WHERE id = ?').run(invite.id)
      return { id: Number(info.lastInsertRowid) }
    })()

    if ('fail' in result) throw result.fail
    const token = createSession(db, result.id)
    setSessionCookie(reply, config, token)
    return { user: publicUser({ id: result.id, username: body.username, role: 'user' }) }
  })

  app.post('/login', { config: strict }, async (req, reply) => {
    const body = parse(loginBody, req.body)
    const user = db.prepare('SELECT id, username, pass_hash, role, email, disabled_at FROM users WHERE username = ?').get(body.username.trim()) as
      | UserRow
      | undefined
    const bad = new HttpError(401, 'invalid_credentials', 'Неверное имя или пароль')
    if (!user) {
      await verifyDummy(body.password)
      throw bad
    }
    if (!(await verifyPassword(body.password, user.pass_hash))) throw bad
    if (user.disabled_at) throw new HttpError(403, 'disabled', 'Аккаунт заблокирован администратором')
    const token = createSession(db, user.id)
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(Date.now(), user.id)
    setSessionCookie(reply, config, token)
    return { user: publicUser(user) }
  })

  app.post('/logout', async (req, reply) => {
    if (req.sessionId) db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId)
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })

  /** Everything the server stores about the signed in user. */
  app.get('/export', { preHandler: requireUser }, async (req, reply) => {
    const id = req.user!.id
    const account = db.prepare('SELECT username, email, created_at FROM users WHERE id = ?').get(id) as {
      username: string
      email: string | null
      created_at: number
    }
    const records = db.prepare('SELECT kind, key, data, updated_at FROM records WHERE user_id = ? ORDER BY kind, key').all(id) as {
      kind: string
      key: string
      data: string
      updated_at: number
    }[]
    const logs = db.prepare('SELECT uid, ts, data FROM logs WHERE user_id = ? ORDER BY ts').all(id) as { uid: string; ts: number; data: string }[]
    const reports = db.prepare('SELECT subject, kind, message, status, created_at FROM reports WHERE user_id = ? ORDER BY created_at').all(id)
    reply.header('Content-Disposition', 'attachment; filename="kumi-kanji-account.json"')
    return {
      format: 'kumi-kanji-account',
      exportedAt: new Date().toISOString(),
      account: { username: account.username, email: account.email, createdAt: account.created_at },
      progress: {
        records: records.map((r) => ({ kind: r.kind, key: r.key, data: JSON.parse(r.data), updatedAt: r.updated_at })),
        logs: logs.map((l) => ({ uid: l.uid, ts: l.ts, data: JSON.parse(l.data) })),
      },
      reports,
    }
  })

  app.post('/delete-account', { preHandler: requireUser, config: strict }, async (req, reply) => {
    const body = parse(z.object({ password: z.string().min(1).max(128) }), req.body)
    if (req.user!.role === 'admin') throw new HttpError(403, 'admin_protected', 'Аккаунт администратора нельзя удалить')
    const user = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user!.id) as { pass_hash: string }
    if (!(await verifyPassword(body.password, user.pass_hash))) throw new HttpError(403, 'invalid_credentials', 'Неверный пароль')
    db.transaction(() => {
      db.prepare("UPDATE reports SET username = '(удалён)' WHERE user_id = ?").run(req.user!.id)
      db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id)
    })()
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })

  app.post('/change-password', { preHandler: requireUser, config: strict }, async (req) => {
    const body = parse(changeBody, req.body)
    const user = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user!.id) as { pass_hash: string }
    if (!(await verifyPassword(body.currentPassword, user.pass_hash))) throw new HttpError(403, 'invalid_credentials', 'Текущий пароль неверный')
    const hash = await hashPassword(body.newPassword)
    db.transaction(() => {
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, req.user!.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user!.id, req.sessionId)
    })()
    return { ok: true }
  })

  app.post('/change-username', { preHandler: requireUser, config: strict }, async (req) => {
    const body = parse(usernameBody, req.body)
    const me = req.user!
    const user = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(me.id) as { pass_hash: string }
    if (!(await verifyPassword(body.password, user.pass_hash))) throw new HttpError(403, 'invalid_credentials', 'Неверный пароль')
    // the name is unique ignoring case, but the owner may change the case of their own name
    const taken = db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(body.username, me.id)
    if (taken) throw new HttpError(409, 'username_taken', 'Это имя уже занято')
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(body.username, me.id)
    return { user: publicUser({ ...me, username: body.username }) }
  })

  app.post('/email', { preHandler: requireUser, config: strict }, async (req) => {
    const body = parse(emailBody, req.body)
    const me = req.user!
    const email = body.email === '' ? null : body.email
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, me.id)
    return { user: publicUser({ ...me, email }) }
  })
}
