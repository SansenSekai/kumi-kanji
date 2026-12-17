import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export interface Config {
  port: number
  host: string
  dbPath: string
  /** e.g. https://kanji.example.com, used to decide whether cookies are `Secure` */
  publicUrl: string
  /** default cap on accounts, can be changed from the admin panel */
  maxUsers: number
  staticDir: string
  trustProxy: boolean
  rateLimit: boolean
  version: string
}

export function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    return pkg.version
  } catch {
    return '0.0.0'
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '127.0.0.1',
    dbPath: resolve(env.DB_PATH ?? 'storage/app.sqlite'),
    publicUrl: env.PUBLIC_URL ?? 'http://localhost:3000',
    maxUsers: Number(env.MAX_USERS ?? 100),
    staticDir: resolve(env.STATIC_DIR ?? 'dist'),
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    rateLimit: env.RATE_LIMIT !== '0',
    version: readVersion(),
  }
}
