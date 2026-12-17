import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'

const config = loadConfig()
const db = openDb(config.dbPath)
const app = await buildApp(config, db)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.close().finally(() => {
      db.close()
      process.exit(0)
    })
  })
}

await app.listen({ port: config.port, host: config.host })
const admin = db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()
if (!admin) app.log.warn('Администратор ещё не создан: выполните `npm run admin:create`')
