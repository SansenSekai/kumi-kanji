import { existsSync } from 'node:fs'
import { join } from 'node:path'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import { PROTOCOL_VERSION } from '../shared/protocol.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { HttpError } from './http.ts'
import { hashToken } from './security.ts'
import { COOKIE, SESSION_TTL, setSessionCookie } from './session.ts'
import { authRoutes } from './routes/auth.ts'
import { adminRoutes } from './routes/admin.ts'
import { syncRoutes } from './routes/sync.ts'
import { reportRoutes } from './routes/reports.ts'

const REFRESH_AFTER = 10 * 60 * 1000

export async function buildApp(config: Config, db: Db): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : { level: 'info' },
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
  })
  app.decorate('db', db)
  app.decorate('config', config)
  app.decorateRequest('user', null)
  app.decorateRequest('sessionId', null)

  await app.register(cookie)
  if (config.rateLimit) await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute' })

  // --- session lookup (sliding expiration) ---
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const token = req.cookies[COOKIE]
    if (!token) return
    const id = hashToken(token)
    const now = Date.now()
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.email, s.last_used_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > ? AND u.disabled_at IS NULL`,
      )
      .get(id, now) as { id: number; username: string; role: 'user' | 'admin'; email: string | null; last_used_at: number } | undefined
    if (!row) return
    req.user = { id: row.id, username: row.username, role: row.role, email: row.email }
    req.sessionId = id
    if (now - row.last_used_at > REFRESH_AFTER) {
      db.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?').run(now, now + SESSION_TTL, id)
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, row.id)
      setSessionCookie(reply, config, token)
    }
  })

  // --- CSRF: state changing API calls must come from our own origin ---
  app.addHook('onRequest', async (req: FastifyRequest) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return
    if (!req.url.startsWith('/api/')) return
    const origin = req.headers.origin
    if (!origin) return
    let host: string
    try {
      host = new URL(origin).host
    } catch {
      throw new HttpError(403, 'bad_origin', 'Запрос с неизвестного источника')
    }
    if (host !== req.headers.host) throw new HttpError(403, 'bad_origin', 'Запрос с неизвестного источника')
  })

  app.addHook('onSend', async (req: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'same-origin')
    reply.header('X-Frame-Options', 'DENY')
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store')
    } else {
      reply.header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      )
    }
    return payload
  })

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message })
    const status = err.statusCode ?? 500
    if (status === 429) return reply.status(429).send({ error: 'rate_limited', message: 'Слишком много попыток, попробуйте позже' })
    if (status === 413) return reply.status(413).send({ error: 'too_large', message: 'Слишком большой запрос' })
    if (status < 500) return reply.status(status).send({ error: err.code ?? 'bad_request', message: 'Некорректный запрос' })
    req.log.error(err)
    return reply.status(500).send({ error: 'internal', message: 'Внутренняя ошибка сервера' })
  })

  app.get('/api/v1/health', async () => ({ ok: true, version: config.version, protocol: PROTOCOL_VERSION }))

  await app.register(authRoutes, { prefix: '/api/v1/auth' })
  await app.register(syncRoutes, { prefix: '/api/v1/sync' })
  await app.register(reportRoutes, { prefix: '/api/v1/reports' })
  await app.register(adminRoutes, { prefix: '/api/v1/admin' })

  // --- static client ---
  const indexFile = join(config.staticDir, 'index.html')
  if (existsSync(indexFile)) {
    await app.register(fastifyStatic, {
      root: config.staticDir,
      setHeaders(res, path) {
        const base = path.replace(/\\/g, '/')
        if (/\/assets\//.test(base)) res.header('Cache-Control', 'public, max-age=31536000, immutable')
        else res.header('Cache-Control', 'no-cache')
      },
    })
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'not_found', message: 'Не найдено' })
    if (existsSync(indexFile) && req.method === 'GET') return reply.header('Cache-Control', 'no-cache').sendFile('index.html')
    return reply.status(404).send('Not found')
  })

  return app
}


