import type { FastifyReply, FastifyRequest } from 'fastify'
import type { ZodType } from 'zod'
import type { Role } from '../shared/protocol.ts'
import type { Db } from './db.ts'
import type { Config } from './config.ts'

export class HttpError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface SessionUser {
  id: number
  username: string
  role: Role
  email: string | null
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null
    sessionId: string | null
  }
  interface FastifyInstance {
    db: Db
    config: Config
  }
}

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    const first = result.error.issues[0]
    throw new HttpError(400, 'bad_request', `Некорректные данные${first ? `: ${first.path.join('.') || 'запрос'}` : ''}`)
  }
  return result.data
}

export function requireUser(req: FastifyRequest, _reply: FastifyReply, done: (err?: Error) => void) {
  if (!req.user) return done(new HttpError(401, 'unauthorized', 'Нужно войти в аккаунт'))
  done()
}

export function requireAdmin(req: FastifyRequest, _reply: FastifyReply, done: (err?: Error) => void) {
  if (!req.user) return done(new HttpError(401, 'unauthorized', 'Нужно войти в аккаунт'))
  if (req.user.role !== 'admin') return done(new HttpError(403, 'forbidden', 'Недостаточно прав'))
  done()
}
