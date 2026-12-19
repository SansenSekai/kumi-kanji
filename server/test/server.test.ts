import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Client, createAdmin, createEnv, makeInvite, type TestEnv } from './helpers.ts'

let env: TestEnv
beforeEach(async () => {
  env = await createEnv()
})
afterEach(() => env.close())

async function adminClient() {
  const { username, password } = await createAdmin(env)
  const c = new Client(env)
  const res = await c.login(username, password)
  expect(res.status).toBe(200)
  return c
}

async function registered(code: string, username = 'alice', password = 'password-123') {
  const c = new Client(env)
  const res = await c.post('/api/v1/auth/register', { username, password, inviteCode: code })
  return { c, res }
}

describe('auth', () => {
  it('requires a login for the API', async () => {
    const c = new Client(env)
    expect((await c.get('/api/v1/sync/pull')).status).toBe(401)
    expect((await c.get('/api/v1/admin/users')).status).toBe(401)
    expect((await c.get('/api/v1/auth/me')).body.user).toBeNull()
  })

  it('logs in, keeps the session and logs out', async () => {
    const { username, password } = await createAdmin(env)
    const c = new Client(env)
    expect((await c.login(username, 'wrong-password')).status).toBe(401)
    expect((await c.login('nobody', 'whatever-123')).status).toBe(401)
    expect((await c.login(username, password)).status).toBe(200)
    expect((await c.get('/api/v1/auth/me')).body.user.username).toBe('boss')
    await c.post('/api/v1/auth/logout')
    expect((await c.get('/api/v1/auth/me')).body.user).toBeNull()
  })

  it('stores only hashes', async () => {
    await createAdmin(env)
    const c = new Client(env)
    await c.login('boss', 'admin-password-1')
    const session = env.db.prepare('SELECT id FROM sessions').get() as { id: string }
    expect(c.cookie).not.toContain(session.id)
    const user = env.db.prepare('SELECT pass_hash FROM users').get() as { pass_hash: string }
    expect(user.pass_hash.startsWith('scrypt$')).toBe(true)
    expect(user.pass_hash).not.toContain('admin-password-1')
  })

  it('changes the password and revokes other sessions', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin)
    const { c } = await registered(code)
    const other = new Client(env)
    await other.login('alice', 'password-123')
    expect((await c.post('/api/v1/auth/change-password', { currentPassword: 'nope-nope-1', newPassword: 'new-password-1' })).status).toBe(403)
    expect((await c.post('/api/v1/auth/change-password', { currentPassword: 'password-123', newPassword: 'new-password-1' })).status).toBe(200)
    expect((await other.get('/api/v1/auth/me')).body.user).toBeNull()
    expect((await c.get('/api/v1/auth/me')).body.user.username).toBe('alice')
    expect((await new Client(env).login('alice', 'new-password-1')).status).toBe(200)
  })

  it('rejects cross-origin state changing requests', async () => {
    const res = await new Client(env).post('/api/v1/auth/login', { username: 'a', password: 'b' }, { origin: 'https://evil.example', host: 'kanji.example' })
    expect(res.status).toBe(403)
    const ok = await new Client(env).post('/api/v1/auth/login', { username: 'a', password: 'b' }, { origin: 'https://kanji.example', host: 'kanji.example' })
    expect(ok.status).toBe(401)
  })
})

describe('invites and registration', () => {
  it('registers only with a valid code', async () => {
    const admin = await adminClient()
    expect((await registered('AAAAA-AAAAA')).res.status).toBe(403)
    const code = await makeInvite(admin)
    const { res } = await registered(code.toLowerCase().replace('-', ' '))
    expect(res.status).toBe(200)
    expect(res.body.user.role).toBe('user')
  })

  it('single-use code works once', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin)
    expect((await registered(code, 'one')).res.status).toBe(200)
    const second = await registered(code, 'two')
    expect(second.res.status).toBe(403)
    expect(second.res.body.error).toBe('invalid_invite')
  })

  it('multi-use code is limited to max uses', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin, { maxUses: 2 })
    expect((await registered(code, 'one')).res.status).toBe(200)
    expect((await registered(code, 'two')).res.status).toBe(200)
    expect((await registered(code, 'three')).res.status).toBe(403)
  })

  it('revoked and expired codes do not work', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin)
    const list = (await admin.get('/api/v1/admin/invites')).body.invites
    expect((await admin.del(`/api/v1/admin/invites/${list[0].id}`)).status).toBe(200)
    expect((await registered(code)).res.status).toBe(403)

    const code2 = await makeInvite(admin, { expiresInDays: 1 })
    env.db.prepare('UPDATE invites SET expires_at = ? WHERE code = ?').run(Date.now() - 1000, code2.replace('-', ''))
    expect((await registered(code2)).res.status).toBe(403)
  })

  it('does not allow duplicate usernames (case-insensitive)', async () => {
    const admin = await adminClient()
    expect((await registered(await makeInvite(admin), 'Alice')).res.status).toBe(200)
    const dup = await registered(await makeInvite(admin), 'alice')
    expect(dup.res.status).toBe(409)
    // the invite must not be consumed by the failed attempt
    const invites = (await admin.get('/api/v1/admin/invites')).body.invites
    expect(invites[0].usedCount).toBe(0)
  })

  it('validates username and password', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin, { maxUses: 5 })
    expect((await registered(code, 'ab')).res.status).toBe(400)
    expect((await registered(code, 'bad name!')).res.status).toBe(400)
    expect((await registered(code, 'valid_name', 'short')).res.status).toBe(400)
  })

  it('honours the registration switch and the user cap', async () => {
    const admin = await adminClient()
    const code = await makeInvite(admin, { maxUses: 10 })
    await admin.put('/api/v1/admin/settings', { registrationOpen: false })
    expect((await registered(code, 'one')).res.status).toBe(403)
    await admin.put('/api/v1/admin/settings', { registrationOpen: true, maxUsers: 2 })
    expect((await registered(code, 'one')).res.status).toBe(200) // admin + one = 2
    const full = await registered(code, 'two')
    expect(full.res.status).toBe(403)
    expect(full.res.body.error).toBe('registration_full')
  })
})

describe('admin', () => {
  it('is only available to the admin account', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    expect((await c.get('/api/v1/admin/users')).status).toBe(403)
    expect((await c.get('/api/v1/admin/overview')).status).toBe(403)
    expect((await c.post('/api/v1/admin/invites', {})).status).toBe(403)
  })

  it('cannot create a second admin', async () => {
    const admin = await adminClient()
    expect(() => env.db.prepare("INSERT INTO users (username, pass_hash, role, created_at) VALUES ('x', 'y', 'admin', 1)").run()).toThrow()
    // and nothing in the API can change roles
    const { c } = await registered(await makeInvite(admin))
    const me = (await c.get('/api/v1/auth/me')).body.user
    expect((await admin.patch(`/api/v1/admin/users/${me.id}`, { role: 'admin' })).status).toBe(200)
    expect((await c.get('/api/v1/auth/me')).body.user.role).toBe('user')
  })

  it('blocks, resets passwords and deletes users, but not the admin', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    const me = (await c.get('/api/v1/auth/me')).body.user
    const adminId = (await admin.get('/api/v1/auth/me')).body.user.id

    await admin.patch(`/api/v1/admin/users/${me.id}`, { disabled: true })
    expect((await c.get('/api/v1/auth/me')).body.user).toBeNull()
    const blocked = await new Client(env).login('alice', 'password-123')
    expect(blocked.status).toBe(403)

    await admin.patch(`/api/v1/admin/users/${me.id}`, { disabled: false, password: 'reset-password-1' })
    expect((await new Client(env).login('alice', 'password-123')).status).toBe(401)
    expect((await new Client(env).login('alice', 'reset-password-1')).status).toBe(200)

    expect((await admin.patch(`/api/v1/admin/users/${adminId}`, { disabled: true })).status).toBe(400)
    expect((await admin.del(`/api/v1/admin/users/${adminId}`)).status).toBe(400)

    expect((await admin.del(`/api/v1/admin/users/${me.id}`)).status).toBe(200)
    expect((await new Client(env).login('alice', 'reset-password-1')).status).toBe(401)
  })

  it('resets a password to a random readable one and signs the user out', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    const me = (await c.get('/api/v1/auth/me')).body.user
    const adminId = (await admin.get('/api/v1/auth/me')).body.user.id

    // only the admin may do this, and only for ordinary users that exist
    expect((await c.post(`/api/v1/admin/users/${me.id}/reset-password`)).status).toBe(403)
    expect((await admin.post(`/api/v1/admin/users/${adminId}/reset-password`)).status).toBe(400)
    expect((await admin.post('/api/v1/admin/users/9999/reset-password')).status).toBe(404)

    const first = await admin.post(`/api/v1/admin/users/${me.id}/reset-password`)
    expect(first.status).toBe(200)
    // 10 characters in two groups, no look-alikes (i, l, o, 0, 1)
    expect(first.body.password).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/)
    expect((await c.get('/api/v1/auth/me')).body.user).toBeNull()
    expect((await new Client(env).login('alice', 'password-123')).status).toBe(401)
    expect((await new Client(env).login('alice', first.body.password)).status).toBe(200)

    const second = await admin.post(`/api/v1/admin/users/${me.id}/reset-password`)
    expect(second.body.password).not.toBe(first.body.password)
    expect((await new Client(env).login('alice', first.body.password)).status).toBe(401)
    expect((await new Client(env).login('alice', second.body.password)).status).toBe(200)

    // the password is not kept anywhere in plain text
    const row = env.db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(me.id) as { pass_hash: string }
    expect(row.pass_hash).not.toContain(second.body.password)
  })

  it('shows a learner progress to the admin only, without changing anything', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    const other = (await registered(await makeInvite(admin), 'bob')).c
    const me = (await c.get('/api/v1/auth/me')).body.user
    const now = Date.now()
    await c.post('/api/v1/sync/push', {
      epoch: null,
      records: [
        { kind: 'card', key: 'k:日', data: { type: 'k', state: 2, stability: 30, difficulty: 4.5, reps: 5, lapses: 1, due: new Date(now + 86400000).toISOString(), learnedAt: now - 1000 }, updatedAt: 10 },
        { kind: 'card', key: 'r:亻', data: 'broken', updatedAt: 10 },
        { kind: 'confusion', key: '日>月', data: { id: '日>月', target: '日', chosen: '月', count: 3, last: now }, updatedAt: 10 },
        { kind: 'setting', key: 'settings', data: { startLevel: 4, lessonSize: 5 }, updatedAt: 10 },
      ],
      logs: [
        { uid: 'log-00001', ts: now - 1000, data: { item: 'k:日', exercise: 'gap', correct: true, rating: 3 } },
        { uid: 'log-00002', ts: now - 500, data: { item: 'k:日', exercise: 'stroke', correct: false, rating: 1 } },
        // too old for the detailed view, but still counted in the total
        { uid: 'log-00003', ts: now - 400 * 86400000, data: { item: 'k:日', exercise: 'gap', correct: true, rating: 3 } },
        { uid: 'log-00004', ts: now - 100, data: {} },
      ],
    })

    // other users and anonymous callers cannot read it
    expect((await other.get(`/api/v1/admin/users/${me.id}/progress`)).status).toBe(403)
    expect((await new Client(env).get(`/api/v1/admin/users/${me.id}/progress`)).status).toBe(401)
    expect((await admin.get('/api/v1/admin/users/9999/progress')).status).toBe(404)

    const res = await admin.get(`/api/v1/admin/users/${me.id}/progress`)
    expect(res.status).toBe(200)
    const p = res.body
    expect(p.user).toMatchObject({ id: me.id, username: 'alice', role: 'user' })
    expect(p.startLevel).toBe(4)
    expect(p.cards).toHaveLength(2)
    const card = p.cards.find((x: { id: string }) => x.id === 'k:日')
    expect(card).toMatchObject({ state: 2, stability: 30, difficulty: 4.5, reps: 5, lapses: 1 })
    expect(card.due).toBeGreaterThan(now)
    // a damaged record does not break the view
    expect(p.cards.find((x: { id: string }) => x.id === 'r:亻')).toMatchObject({ state: 0, lapses: 0, due: null })
    expect(p.confusions).toEqual([{ target: '日', chosen: '月', count: 3, last: now }])
    // oldest first; the old answer is only in the total; an entry without an item is skipped
    expect(p.logs.map((l: { exercise: string }) => l.exercise)).toEqual(['gap', 'stroke'])
    expect(p.logs[1]).toMatchObject({ item: 'k:日', correct: false, rating: 1 })
    expect(p.logsTotal).toBe(4)
    expect(p.firstLogAt).toBe(now - 400 * 86400000)

    // reading it changed nothing
    const pull = (await c.get('/api/v1/sync/pull?since=0')).body
    expect(pull.records).toHaveLength(4)
    expect(pull.logs).toHaveLength(4)
  })

  it('defaults the start level and returns empty progress for a user without data', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    const me = (await c.get('/api/v1/auth/me')).body.user
    const p = (await admin.get(`/api/v1/admin/users/${me.id}/progress`)).body
    expect(p).toMatchObject({ startLevel: 5, cards: [], logs: [], confusions: [], logsTotal: 0, firstLogAt: null })
  })

  it('lists users with counters and an overview', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    await c.post('/api/v1/sync/push', {
      epoch: null,
      records: [{ kind: 'card', key: 'k:日', data: { due: 1 }, updatedAt: 1000 }],
      logs: [{ uid: 'aaaaaaaa-1', ts: 5, data: {} }],
    })
    const users = (await admin.get('/api/v1/admin/users')).body.users
    const alice = users.find((u: { username: string }) => u.username === 'alice')
    expect(alice.cards).toBe(1)
    expect(alice.logs).toBe(1)
    const overview = (await admin.get('/api/v1/admin/overview')).body
    expect(overview.users).toBe(2)
    expect(overview.cards).toBe(1)
  })
})

describe('sync', () => {
  async function user(name = 'alice') {
    const admin = await adminClient()
    return (await registered(await makeInvite(admin), name)).c
  }

  const rec = (key: string, updatedAt: number, value: unknown = key) => ({ kind: 'card' as const, key, data: { v: value }, updatedAt })

  it('stores and returns records and logs', async () => {
    const c = await user()
    const push = await c.post('/api/v1/sync/push', {
      epoch: null,
      records: [rec('k:日', 10), rec('k:月', 20)],
      logs: [{ uid: 'log-00001', ts: 5, data: { item: 'k:日' } }],
    })
    expect(push.status).toBe(200)
    const pull = (await c.get('/api/v1/sync/pull?since=0')).body
    expect(pull.records).toHaveLength(2)
    expect(pull.logs).toHaveLength(1)
    expect(pull.more).toBe(false)
    expect(pull.cursor).toBe(pull.rev)
    const again = (await c.get(`/api/v1/sync/pull?since=${pull.cursor}`)).body
    expect(again.records).toHaveLength(0)
  })

  it('last write wins per record and logs are deduplicated', async () => {
    const c = await user()
    await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 100, 'new')], logs: [{ uid: 'log-00001', ts: 1, data: {} }] })
    await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 50, 'old')], logs: [{ uid: 'log-00001', ts: 1, data: {} }] })
    const pull = (await c.get('/api/v1/sync/pull?since=0')).body
    expect(pull.records).toHaveLength(1)
    expect(pull.records[0].data.v).toBe('new')
    expect(pull.logs).toHaveLength(1)
    await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 200, 'newer')], logs: [] })
    expect((await c.get('/api/v1/sync/pull?since=0')).body.records[0].data.v).toBe('newer')
  })

  it('clamps timestamps from the future', async () => {
    const c = await user()
    await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', Date.now() + 10 * 86400000)], logs: [] })
    const [r] = (await c.get('/api/v1/sync/pull?since=0')).body.records
    expect(r.updatedAt).toBeLessThan(Date.now() + 2 * 60 * 1000)
  })

  it('paginates pulls', async () => {
    const c = await user()
    await c.post('/api/v1/sync/push', {
      epoch: null,
      records: Array.from({ length: 5 }, (_, i) => rec(`k:${i}`, 10 + i)),
      logs: Array.from({ length: 4 }, (_, i) => ({ uid: `log-0000${i}`, ts: i, data: {} })),
    })
    let since = 0
    let records = 0
    let logs = 0
    for (let i = 0; i < 20; i++) {
      const page = (await c.get(`/api/v1/sync/pull?since=${since}&limit=3`)).body
      records += page.records.length
      logs += page.logs.length
      since = page.cursor
      if (!page.more) break
    }
    expect(records).toBe(5)
    expect(logs).toBe(4)
  })

  it('isolates users from each other', async () => {
    const admin = await adminClient()
    const a = (await registered(await makeInvite(admin), 'aaa')).c
    const b = (await registered(await makeInvite(admin), 'bbb')).c
    await a.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 1)], logs: [] })
    expect((await b.get('/api/v1/sync/pull?since=0')).body.records).toHaveLength(0)
  })

  it('replace wipes data and bumps the epoch so other devices notice', async () => {
    const c = await user()
    const first = (await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 1)], logs: [{ uid: 'log-00001', ts: 1, data: {} }] })).body
    const replaced = (await c.post('/api/v1/sync/replace', { records: [rec('k:月', 2)], logs: [] })).body
    expect(replaced.epoch).toBe(first.epoch + 1)
    const pull = (await c.get('/api/v1/sync/pull?since=0')).body
    expect(pull.epoch).toBe(replaced.epoch)
    expect(pull.records.map((r: { key: string }) => r.key)).toEqual(['k:月'])
    expect(pull.logs).toHaveLength(0)
    const stale = await c.post('/api/v1/sync/push', { epoch: first.epoch, records: [rec('k:火', 3)], logs: [] })
    expect(stale.status).toBe(409)
    expect(stale.body.error).toBe('epoch_changed')
  })

  it('gives every new account its own epoch, so progress from another server is not merged in', async () => {
    const admin = await adminClient()
    const c = (await registered(await makeInvite(admin), 'epoch-one')).c
    const epoch = (await c.post('/api/v1/sync/push', { epoch: null, records: [rec('k:日', 1)], logs: [] })).body.epoch
    expect(epoch).toBeGreaterThan(0)
    const other = (await registered(await makeInvite(admin), 'epoch-two')).c
    const stale = await other.post('/api/v1/sync/push', { epoch, records: [rec('k:日', 1)], logs: [] })
    expect(stale.status).toBe(409)
    expect(stale.body.error).toBe('epoch_changed')
  })

  it('rejects malformed payloads', async () => {
    const c = await user()
    expect((await c.post('/api/v1/sync/push', { epoch: null, records: [{ kind: 'bogus', key: 'x', data: 1, updatedAt: 1 }], logs: [] })).status).toBe(400)
    expect((await c.post('/api/v1/sync/push', { records: [] })).status).toBe(400)
  })
})

describe('reports', () => {
  async function user(name = 'alice') {
    const admin = await adminClient()
    return { admin, c: (await registered(await makeInvite(admin), name)).c }
  }
  const report = { subject: 'k:日', kind: 'translation', message: 'Перевод неточный' }

  it('requires a login and validates input', async () => {
    expect((await new Client(env).post('/api/v1/reports', report)).status).toBe(401)
    const { c } = await user()
    expect((await c.post('/api/v1/reports', { ...report, kind: 'bogus' })).status).toBe(400)
    expect((await c.post('/api/v1/reports', { ...report, message: 'x' })).status).toBe(400)
    expect((await c.post('/api/v1/reports', { ...report, message: 'x'.repeat(1001) })).status).toBe(400)
  })

  it('lets the admin review and resolve reports', async () => {
    const { admin, c } = await user()
    expect((await c.post('/api/v1/reports', report)).status).toBe(200)
    expect((await c.get('/api/v1/admin/reports')).status).toBe(403)
    expect((await admin.get('/api/v1/admin/overview')).body.openReports).toBe(1)
    const list = (await admin.get('/api/v1/admin/reports')).body.reports
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ username: 'alice', subject: 'k:日', kind: 'translation', status: 'open' })
    expect((await admin.patch(`/api/v1/admin/reports/${list[0].id}`, { status: 'resolved' })).status).toBe(200)
    expect((await admin.get('/api/v1/admin/reports')).body.reports).toHaveLength(0)
    expect((await admin.get('/api/v1/admin/reports?status=resolved')).body.reports).toHaveLength(1)
    expect((await admin.get('/api/v1/admin/overview')).body.openReports).toBe(0)
    expect((await admin.del(`/api/v1/admin/reports/${list[0].id}`)).status).toBe(200)
    expect((await admin.get('/api/v1/admin/reports?status=all')).body.reports).toHaveLength(0)
  })

  it('limits open reports per user', async () => {
    const { c } = await user()
    for (let i = 0; i < 30; i++) expect((await c.post('/api/v1/reports', report)).status).toBe(200)
    expect((await c.post('/api/v1/reports', report)).status).toBe(429)
  })
})

describe('account data', () => {
  it('exports the data stored for the user', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    await c.post('/api/v1/sync/push', {
      epoch: null,
      records: [{ kind: 'card', key: 'k:日', data: { due: 1 }, updatedAt: 10 }],
      logs: [{ uid: 'log-00001', ts: 5, data: { item: 'k:日' } }],
    })
    await c.post('/api/v1/reports', { subject: 'k:日', kind: 'other', message: 'Привет' })
    const res = await c.get('/api/v1/auth/export')
    expect(res.status).toBe(200)
    expect(res.headers['content-disposition']).toContain('attachment')
    expect(res.body.account.username).toBe('alice')
    expect(res.body.progress.records).toHaveLength(1)
    expect(res.body.progress.logs).toHaveLength(1)
    expect(res.body.reports).toHaveLength(1)
    expect((await new Client(env).get('/api/v1/auth/export')).status).toBe(401)
  })

  it('deletes the account with the password, together with the progress', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    await c.post('/api/v1/sync/push', { epoch: null, records: [{ kind: 'card', key: 'k:日', data: {}, updatedAt: 10 }], logs: [{ uid: 'log-00001', ts: 5, data: {} }] })
    await c.post('/api/v1/reports', { subject: 'k:日', kind: 'other', message: 'Привет' })
    expect((await c.post('/api/v1/auth/delete-account', { password: 'wrong-password' })).status).toBe(403)
    expect((await c.get('/api/v1/auth/me')).body.user.username).toBe('alice')
    expect((await c.post('/api/v1/auth/delete-account', { password: 'password-123' })).status).toBe(200)
    expect((await c.get('/api/v1/auth/me')).body.user).toBeNull()
    expect((await new Client(env).login('alice', 'password-123')).status).toBe(401)
    expect(env.db.prepare('SELECT COUNT(*) AS n FROM records').get()).toEqual({ n: 0 })
    expect(env.db.prepare('SELECT COUNT(*) AS n FROM logs').get()).toEqual({ n: 0 })
    // the report stays for the admin, without the name
    const reports = (await admin.get('/api/v1/admin/reports')).body.reports
    expect(reports).toHaveLength(1)
    expect(reports[0].username).toBe('(удалён)')
  })

  it('never deletes the admin account', async () => {
    const admin = await adminClient()
    expect((await admin.post('/api/v1/auth/delete-account', { password: 'admin-password-1' })).status).toBe(403)
    expect((await admin.get('/api/v1/auth/me')).body.user.role).toBe('admin')
  })
})

describe('profile', () => {
  it('changes the username with the password and keeps names unique', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    await registered(await makeInvite(admin), 'bob')
    expect((await c.post('/api/v1/auth/change-username', { username: 'carol', password: 'wrong-password' })).status).toBe(403)
    expect((await c.post('/api/v1/auth/change-username', { username: 'BOB', password: 'password-123' })).status).toBe(409)
    expect((await c.post('/api/v1/auth/change-username', { username: 'x', password: 'password-123' })).status).toBe(400)
    const ok = await c.post('/api/v1/auth/change-username', { username: 'carol', password: 'password-123' })
    expect(ok.status).toBe(200)
    expect(ok.body.user.username).toBe('carol')
    expect((await c.get('/api/v1/auth/me')).body.user.username).toBe('carol')
    expect((await new Client(env).login('carol', 'password-123')).status).toBe(200)
    expect((await new Client(env).login('alice', 'password-123')).status).toBe(401)
    // only the case of the own name changes
    expect((await c.post('/api/v1/auth/change-username', { username: 'Carol', password: 'password-123' })).status).toBe(200)
    expect((await new Client(env).get('/api/v1/auth/me')).body.user).toBeNull()
    expect((await new Client(env).post('/api/v1/auth/change-username', { username: 'zed', password: 'password-123' })).status).toBe(401)
  })

  it('stores an optional e-mail address', async () => {
    const admin = await adminClient()
    const { c } = await registered(await makeInvite(admin))
    expect((await c.get('/api/v1/auth/me')).body.user.email).toBeNull()
    expect((await c.post('/api/v1/auth/email', { email: 'not an address' })).status).toBe(400)
    const ok = await c.post('/api/v1/auth/email', { email: ' Alice@Example.COM ' })
    expect(ok.status).toBe(200)
    expect(ok.body.user.email).toBe('alice@example.com')
    expect((await c.get('/api/v1/auth/me')).body.user.email).toBe('alice@example.com')
    expect((await c.get('/api/v1/auth/export')).body.account.email).toBe('alice@example.com')
    expect((await c.post('/api/v1/auth/email', { email: '' })).body.user.email).toBeNull()
  })
})
