import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { syncNow, useSyncStatus } from '../sync/engine'
import { useAuth } from './AuthContext'

const stateText = { idle: 'синхронизировано', syncing: 'синхронизация…', offline: 'нет соединения', error: 'ошибка' } as const

export function AccountSection() {
  const { user, logout, changePassword } = useAuth()
  const sync = useSyncStatus()
  const pending = useLiveQuery(async () => {
    const counts = await Promise.all([db.cards, db.logs, db.confusions, db.settings].map((t) => t.where('dirty').equals(1).count()))
    return counts.reduce((a, b) => a + b, 0)
  }, [])
  const [changing, setChanging] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  if (!user) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await changePassword(current, next)
      setMessage('Пароль изменён. На других устройствах потребуется войти заново.')
      setChanging(false)
      setCurrent('')
      setNext('')
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  const doLogout = async () => {
    try {
      await logout()
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  return (
    <section>
      <h2>Аккаунт</h2>
      <p>
        Вы вошли как <strong>{user.username}</strong>
        {user.role === 'admin' && ' (администратор)'}.
      </p>
      <p className="muted small">
        Прогресс хранится на сервере и на этом устройстве: {stateText[sync.state]}
        {sync.lastSync && sync.state === 'idle' ? `, ${new Date(sync.lastSync).toLocaleTimeString()}` : ''}
        {pending ? `, ждут отправки: ${pending}` : ''}.
        {sync.error ? ` ${sync.error}` : ''}
      </p>
      <div className="row">
        <button className="btn" onClick={() => void syncNow()} disabled={sync.state === 'syncing'}>
          Синхронизировать
        </button>
        <button className="btn" onClick={() => setChanging((v) => !v)}>
          Сменить пароль
        </button>
        <button className="btn" onClick={doLogout}>
          Выйти
        </button>
      </div>
      {changing && (
        <form onSubmit={submit} className="auth-form inline">
          <label>
            Текущий пароль
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
          </label>
          <label>
            Новый пароль (от 8 символов)
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} maxLength={128} required />
          </label>
          <button className="btn primary">Сохранить</button>
        </form>
      )}
      {message && <p>{message}</p>}
    </section>
  )
}
