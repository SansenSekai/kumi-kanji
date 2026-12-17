import { createInterface } from 'node:readline'
import { loadConfig } from './config.ts'
import { openDb, type Db } from './db.ts'
import { hashPassword } from './security.ts'
import { passwordSchema, usernameSchema } from './routes/auth.ts'

/** Reads answers from the terminal (password input is hidden) or from piped stdin. */
function createPrompter() {
  const tty = Boolean(process.stdin.isTTY)
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: tty })
  let muted = false
  ;(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s) => {
    if (!muted) process.stdout.write(s)
  }
  const lines = rl[Symbol.asyncIterator]()
  return {
    async ask(question: string, hidden = false): Promise<string> {
      if (!tty) {
        process.stdout.write(question + '\n')
        return ((await lines.next()).value ?? '') as string
      }
      return new Promise((resolve) => {
        rl.question(question, (answer) => {
          muted = false
          if (hidden) process.stdout.write('\n')
          resolve(answer)
        })
        muted = hidden
      })
    },
    close: () => rl.close(),
  }
}

async function askNewPassword(p: ReturnType<typeof createPrompter>): Promise<string> {
  const password = await p.ask('Пароль (минимум 8 символов): ', true)
  if (!passwordSchema.safeParse(password).success) throw new Error('Пароль должен быть от 8 до 128 символов')
  const again = await p.ask('Повторите пароль: ', true)
  if (again !== password) throw new Error('Пароли не совпадают')
  return password
}

async function adminCreate(db: Db) {
  if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    throw new Error('Администратор уже существует. Чтобы сменить пароль, выполните `npm run admin:reset`.')
  }
  const p = createPrompter()
  try {
    const parsed = usernameSchema.safeParse(await p.ask('Имя администратора: '))
    if (!parsed.success) throw new Error('Имя: 3–32 символа, буквы, цифры, _ . -')
    const username = parsed.data
    const password = await askNewPassword(p)
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new Error('Такое имя уже занято пользователем')
    db.prepare("INSERT INTO users (username, pass_hash, role, created_at) VALUES (?, ?, 'admin', ?)").run(username, await hashPassword(password), Date.now())
    console.log(`Администратор «${username}» создан.`)
  } finally {
    p.close()
  }
}

async function adminReset(db: Db) {
  const admin = db.prepare("SELECT id, username FROM users WHERE role = 'admin'").get() as { id: number; username: string } | undefined
  if (!admin) throw new Error('Администратор ещё не создан: `npm run admin:create`.')
  const p = createPrompter()
  try {
    console.log(`Сброс пароля администратора «${admin.username}».`)
    const password = await askNewPassword(p)
    db.prepare('UPDATE users SET pass_hash = ?, disabled_at = NULL WHERE id = ?').run(await hashPassword(password), admin.id)
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(admin.id)
    console.log('Пароль обновлён, все сессии администратора завершены.')
  } finally {
    p.close()
  }
}

async function backup(db: Db, target: string | undefined) {
  if (!target) throw new Error('Укажите путь: npm run backup -- backups/app.sqlite')
  await db.backup(target)
  console.log(`Копия базы сохранена: ${target}`)
}

const [command, arg] = process.argv.slice(2)
const config = loadConfig()
const db = openDb(config.dbPath)
try {
  if (command === 'admin:create') await adminCreate(db)
  else if (command === 'admin:reset') await adminReset(db)
  else if (command === 'backup') await backup(db, arg)
  else throw new Error('Команды: admin:create, admin:reset, backup <файл>')
} catch (e) {
  console.error(`Ошибка: ${(e as Error).message}`)
  process.exitCode = 1
} finally {
  db.close()
}
