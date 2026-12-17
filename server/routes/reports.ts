import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { REPORT_KINDS } from '../../shared/protocol.ts'
import { HttpError, parse, requireUser } from '../http.ts'

const MAX_OPEN_PER_USER = 30

const reportBody = z.object({
  subject: z.string().trim().min(1).max(100),
  kind: z.enum(REPORT_KINDS),
  message: z.string().trim().min(3).max(1000),
})

export const reportRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app
  app.addHook('preHandler', requireUser)

  app.post('/', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parse(reportBody, req.body)
    const user = req.user!
    const open = (db.prepare("SELECT COUNT(*) AS n FROM reports WHERE user_id = ? AND status = 'open'").get(user.id) as { n: number }).n
    if (open >= MAX_OPEN_PER_USER) throw new HttpError(429, 'too_many_reports', 'У вас уже много необработанных сообщений, дождитесь ответа администратора')
    db.prepare('INSERT INTO reports (user_id, username, subject, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      user.id,
      user.username,
      body.subject,
      body.kind,
      body.message,
      Date.now(),
    )
    return { ok: true }
  })
}
