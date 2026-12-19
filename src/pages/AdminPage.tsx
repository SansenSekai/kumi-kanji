import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { REPORT_KIND_LABELS, type AdminInvite, type AdminOverview, type AdminReport, type AdminUser } from '../../shared/protocol'
import { api } from '../auth/api'

const fmtDate = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')
const fmtAgo = (ms: number | null) => {
  if (!ms) return 'никогда'
  const min = Math.round((Date.now() - ms) / 60000)
  if (min < 2) return 'только что'
  if (min < 60) return `${min} мин назад`
  if (min < 60 * 24) return `${Math.round(min / 60)} ч назад`
  return `${Math.round(min / 60 / 24)} дн назад`
}

function inviteStatus(i: AdminInvite): string {
  if (i.revokedAt) return 'отозван'
  if (i.usedCount >= i.maxUses) return 'использован'
  if (i.expiresAt && i.expiresAt < Date.now()) return 'истёк'
  return 'действует'
}

export function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [users, setUsers] = useState<AdminUser[]>([])
  const [invites, setInvites] = useState<AdminInvite[]>([])
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [maxUses, setMaxUses] = useState(1)
  const [days, setDays] = useState<number | ''>(14)
  const [maxUsers, setMaxUsers] = useState<number | ''>('')
  const [copied, setCopied] = useState<number | null>(null)
  const [reports, setReports] = useState<AdminReport[]>([])
  const [showResolved, setShowResolved] = useState(false)
  // the password the server just issued; it is not stored anywhere, so it is shown once
  const [issued, setIssued] = useState<{ username: string; password: string } | null>(null)
  const [passwordCopied, setPasswordCopied] = useState(false)

  const load = useCallback(async () => {
    try {
      const [o, u, i, r] = await Promise.all([
        api<AdminOverview>('GET', '/admin/overview'),
        api<{ users: AdminUser[] }>('GET', '/admin/users'),
        api<{ invites: AdminInvite[] }>('GET', '/admin/invites'),
        api<{ reports: AdminReport[] }>('GET', `/admin/reports?status=${showResolved ? 'all' : 'open'}`),
      ])
      setOverview(o)
      setMaxUsers(o.maxUsers)
      setUsers(u.users)
      setInvites(i.invites)
      setReports(r.reports)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [showResolved])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const createInvite = (e: FormEvent) => {
    e.preventDefault()
    return run(() => api('POST', '/admin/invites', { note, maxUses, expiresInDays: days === '' ? null : days }).then(() => setNote('')))
  }

  const link = (i: AdminInvite) => `${location.origin}${location.pathname}#/register?code=${i.code}`
  const copy = async (i: AdminInvite) => {
    try {
      await navigator.clipboard.writeText(link(i))
      setCopied(i.id)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      prompt('Скопируйте ссылку-приглашение:', link(i))
    }
  }

  const resetPassword = async (u: AdminUser) => {
    if (!confirm(`Сбросить пароль «${u.username}» на случайный? Пользователь будет выведен из аккаунта на всех устройствах.`)) return
    try {
      const res = await api<{ password: string }>('POST', `/admin/users/${u.id}/reset-password`)
      setIssued({ username: u.username, password: res.password })
      setPasswordCopied(false)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const copyPassword = async () => {
    if (!issued) return
    try {
      await navigator.clipboard.writeText(issued.password)
      setPasswordCopied(true)
      setTimeout(() => setPasswordCopied(false), 1500)
    } catch {
      prompt('Скопируйте пароль:', issued.password)
    }
  }

  if (!overview) return <div className="loading">{error ?? '…'}</div>

  return (
    <div className="admin">
      <h1>Администрирование</h1>
      {error && <p className="form-error">{error}</p>}

      <div className="stat-cards">
        <Stat n={overview.users} label="пользователей" />
        <Stat n={overview.activeWeek} label="активны за неделю" />
        <Stat n={overview.cards} label="карточек" />
        <Stat n={overview.logs} label="ответов" />
        <Stat n={overview.openReports} label="сообщений об ошибках" />
      </div>
      <p className="muted small">Версия сервера {overview.version}</p>

      <section>
        <h2>Сообщения об ошибках</h2>
        <label className="setting">
          <span>Показывать и обработанные</span>
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
        </label>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>От</th>
                <th>Где</th>
                <th>Что не так</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className={r.status === 'resolved' ? 'muted' : ''}>
                  <td>{fmtDate(r.createdAt)}</td>
                  <td>{r.username}</td>
                  <td>
                    <ReportTarget subject={r.subject} />
                  </td>
                  <td className="wrap">
                    <div className="small muted">{REPORT_KIND_LABELS[r.kind]}</div>
                    <div className="report-text">{r.message}</div>
                  </td>
                  <td className="actions">
                    <button className="btn small" onClick={() => run(() => api('PATCH', `/admin/reports/${r.id}`, { status: r.status === 'open' ? 'resolved' : 'open' }))}>
                      {r.status === 'open' ? 'Готово' : 'Вернуть'}
                    </button>
                    <button className="btn small danger" onClick={() => run(() => api('DELETE', `/admin/reports/${r.id}`))}>
                      Удалить
                    </button>
                  </td>
                </tr>
              ))}
              {reports.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    Сообщений нет.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Регистрация</h2>
        <label className="setting">
          <span>Регистрация по приглашениям открыта</span>
          <input type="checkbox" checked={overview.registrationOpen} onChange={(e) => run(() => api('PUT', '/admin/settings', { registrationOpen: e.target.checked }))} />
        </label>
        <label className="setting">
          <span>Максимум пользователей (включая администратора)</span>
          <span className="row">
            <input type="number" min={1} value={maxUsers} onChange={(e) => setMaxUsers(e.target.value === '' ? '' : Number(e.target.value))} style={{ width: '6rem' }} />
            <button className="btn" disabled={maxUsers === '' || maxUsers === overview.maxUsers} onClick={() => run(() => api('PUT', '/admin/settings', { maxUsers }))}>
              Сохранить
            </button>
          </span>
        </label>
      </section>

      <section>
        <h2>Приглашения</h2>
        <form className="invite-form" onSubmit={createInvite}>
          <label>
            Заметка
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} placeholder="для кого" />
          </label>
          <label>
            Использований
            <input type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} />
          </label>
          <label>
            Срок, дней
            <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value === '' ? '' : Number(e.target.value))} placeholder="без срока" />
          </label>
          <button className="btn primary">Создать код</button>
        </form>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Код</th>
                <th>Заметка</th>
                <th>Использован</th>
                <th>До</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => {
                const status = inviteStatus(i)
                return (
                  <tr key={i.id} className={status === 'действует' ? '' : 'muted'}>
                    <td className="mono">{i.code}</td>
                    <td>{i.note}</td>
                    <td>
                      {i.usedCount} / {i.maxUses}
                    </td>
                    <td>{fmtDate(i.expiresAt)}</td>
                    <td>{status}</td>
                    <td className="actions">
                      {status === 'действует' && (
                        <>
                          <button className="btn small" onClick={() => copy(i)}>
                            {copied === i.id ? 'Скопировано' : 'Ссылка'}
                          </button>
                          <button className="btn small danger" onClick={() => run(() => api('DELETE', `/admin/invites/${i.id}`))}>
                            Отозвать
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
              {invites.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    Приглашений пока нет.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Пользователи</h2>
        {issued && (
          <div className="setting">
            <span>
              Новый пароль для «{issued.username}»: <strong className="mono">{issued.password}</strong>
              <br />
              <span className="muted small">Показывается один раз. Передайте его пользователю: сменить пароль можно в настройках.</span>
            </span>
            <span className="row">
              <button className="btn small" onClick={() => void copyPassword()}>
                {passwordCopied ? 'Скопировано' : 'Копировать'}
              </button>
              <button className="btn small" onClick={() => setIssued(null)}>
                Скрыть
              </button>
            </span>
          </div>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Имя</th>
                <th>Регистрация</th>
                <th>Был(а)</th>
                <th>Карточек</th>
                <th>Ответов</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.disabledAt ? 'muted' : ''}>
                  <td>
                    <Link to={`/admin/users/${u.id}`}>{u.username}</Link>
                    {u.role === 'admin' && <span className="tag"> админ</span>}
                    {u.disabledAt && <span className="tag"> заблокирован</span>}
                  </td>
                  <td>{fmtDate(u.createdAt)}</td>
                  <td>{fmtAgo(u.lastSeenAt)}</td>
                  <td>{u.cards}</td>
                  <td>{u.logs}</td>
                  <td className="actions">
                    <Link to={`/admin/users/${u.id}`} className="btn small">
                      Метрики
                    </Link>
                    {u.role !== 'admin' && (
                      <>
                        <button className="btn small" onClick={() => run(() => api('PATCH', `/admin/users/${u.id}`, { disabled: !u.disabledAt }))}>
                          {u.disabledAt ? 'Разблокировать' : 'Заблокировать'}
                        </button>
                        <button className="btn small" onClick={() => void resetPassword(u)}>
                          Сбросить пароль
                        </button>
                        <button
                          className="btn small danger"
                          onClick={() => {
                            if (confirm(`Удалить «${u.username}» вместе с прогрессом? Это нельзя отменить.`)) void run(() => api('DELETE', `/admin/users/${u.id}`))
                          }}
                        >
                          Удалить
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function ReportTarget({ subject }: { subject: string }) {
  const [type, ...rest] = subject.split(':')
  const ch = rest.join(':')
  if (type === 'k' || type === 'r') {
    return (
      <Link to={`/${type === 'k' ? 'kanji' : 'radical'}/${encodeURIComponent(ch)}`} className="jp">
        {ch}
      </Link>
    )
  }
  return <>{subject}</>
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="stat">
      <div className="stat-n">{n}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}
