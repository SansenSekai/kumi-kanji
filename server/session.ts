import type { FastifyReply } from 'fastify'
import type { Config } from './config.ts'
import { getAppSetting, type Db } from './db.ts'
import { hashToken, newSessionToken } from './security.ts'

export const COOKIE = 'kk_session'
export const SESSION_TTL = 30 * 24 * 3600 * 1000

export function setSessionCookie(reply: FastifyReply, config: Config, token: string) {
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.publicUrl.startsWith('https://'),
    path: '/',
    maxAge: SESSION_TTL / 1000,
  })
}

export function createSession(db: Db, userId: number): string {
  const token = newSessionToken()
  const now = Date.now()
  db.prepare('INSERT INTO sessions (id, user_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    now,
    now,
    now + SESSION_TTL,
  )
  return token
}

export function registrationOpen(db: Db): boolean {
  return getAppSetting(db, 'registration_open') !== '0'
}

export function maxUsers(db: Db, config: Config): number {
  const v = getAppSetting(db, 'max_users')
  return v === undefined ? config.maxUsers : Number(v)
}
