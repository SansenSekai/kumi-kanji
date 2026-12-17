import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.ts'
import { loadConfig } from '../config.ts'
import { openDb, type Db } from '../db.ts'
import { hashPassword } from '../security.ts'

export interface TestEnv {
  app: FastifyInstance
  db: Db
  close(): Promise<void>
}

export async function createEnv(overrides: Record<string, string> = {}): Promise<TestEnv> {
  process.env.NODE_ENV = 'test'
  const config = loadConfig({ DB_PATH: ':memory:', RATE_LIMIT: '0', MAX_USERS: '100', ...overrides })
  config.dbPath = ':memory:'
  const db = openDb(':memory:')
  const app = await buildApp(config, db)
  return {
    app,
    db,
    async close() {
      await app.close()
      db.close()
    },
  }
}

export async function createAdmin(env: TestEnv, username = 'boss', password = 'admin-password-1') {
  env.db
    .prepare("INSERT INTO users (username, pass_hash, role, created_at) VALUES (?, ?, 'admin', ?)")
    .run(username, await hashPassword(password), Date.now())
  return { username, password }
}

/** Minimal cookie jar around app.inject. */
export class Client {
  env: TestEnv
  cookie = ''
  constructor(env: TestEnv) {
    this.env = env
  }

  async request(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.env.app.inject({
      method,
      url,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      ...(body !== undefined ? { payload: body as object } : method === 'GET' ? {} : { payload: {} }),
    })
    const set = res.headers['set-cookie']
    const line = Array.isArray(set) ? set[0] : set
    if (line) {
      const pair = line.split(';')[0]
      this.cookie = pair.endsWith('=') ? '' : pair
    }
    return { status: res.statusCode, body: res.json() as any, headers: res.headers }
  }

  get = (url: string) => this.request('GET', url)
  post = (url: string, body?: unknown, headers?: Record<string, string>) => this.request('POST', url, body, headers)
  put = (url: string, body?: unknown) => this.request('PUT', url, body)
  patch = (url: string, body?: unknown) => this.request('PATCH', url, body)
  del = (url: string) => this.request('DELETE', url)

  async login(username: string, password: string) {
    return this.post('/api/v1/auth/login', { username, password })
  }
}

export async function makeInvite(admin: Client, body: Record<string, unknown> = {}): Promise<string> {
  const res = await admin.post('/api/v1/admin/invites', body)
  return res.body.invite.code as string
}
