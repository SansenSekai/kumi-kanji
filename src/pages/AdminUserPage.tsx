import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { AdminUserProgress } from '../../shared/protocol'
import { api } from '../auth/api'
import { useStore } from '../data/store'
import { itemsBeforeLevel } from '../learning/curriculum'
import { TRAINERS } from '../learning/exercises'
import { summarizeProgress, type Level, type Tally } from '../admin/userProgress'

const fmtDate = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
const pct = (t: Tally) => (t.n ? Math.round((t.ok / t.n) * 100) : 0)
const kindTitle = (k: string) => (k === 'lesson' ? 'Проверка в уроке' : (TRAINERS.find((t) => t.kind === k)?.title ?? k))
const WEEKDAYS = ['сегодня', 'завтра']

export function AdminUserPage() {
  const { id } = useParams()
  const store = useStore()
  const [data, setData] = useState<AdminUserProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    api<AdminUserProgress>('GET', `/admin/users/${id}/progress`)
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [id])

  const s = useMemo(() => {
    if (!data) return null
    return summarizeProgress(data, {
      kanjiLevel: new Map<string, Level>(store.kanji.map((k) => [k.ch, k.jlpt])),
      totalKanji: store.kanji.length,
      totalRadicals: store.radicals.length,
      assumed: new Set(itemsBeforeLevel(store, data.startLevel)),
      now: Date.now(),
    })
  }, [data, store])

  if (!data || !s) {
    return (
      <div className="admin">
        <p>
          <Link to="/admin">← Администрирование</Link>
        </p>
        {error ? <p className="form-error">{error}</p> : <div className="loading">…</div>}
      </div>
    )
  }

  const maxDaily = Math.max(1, ...s.daily.map((d) => d.n))
  const maxForecast = Math.max(1, ...s.forecast)
  const pace = s.learnedPerWeek.reduce((a, b) => a + b, 0) / s.learnedPerWeek.length
  const itemLink = (id: string) => `/${id.startsWith('r:') ? 'radical' : 'kanji'}/${encodeURIComponent(id.slice(2))}`
  const logDays = Math.round((Date.now() - data.logsFrom) / 86400000)

  return (
    <div className="admin stats">
      <p>
        <Link to="/admin">← Администрирование</Link>
      </p>
      <h1>{data.user.username}</h1>
      <p className="muted small">
        Регистрация {fmtDate(data.user.createdAt)} · заходил(а) {fmtDate(data.user.lastSeenAt)} · первый ответ {fmtDate(s.firstAnswerAt)} · начальный уровень N{data.startLevel}
      </p>

      <div className="stat-cards">
        <Stat n={s.kanjiCards} label={`кандзи из ${store.kanji.length}`} />
        <Stat n={s.radicalCards} label={`радикалов из ${store.radicals.length}`} />
        <Stat n={s.mature} label="закреплено (интервал ≥ 3 нед.)" />
        <Stat n={s.learning} label="в изучении" />
        <Stat n={s.answersToday} label="ответов сегодня" />
        <Stat n={s.streak} label="дней подряд" />
        <Stat n={s.activeDays30} label="активных дней из 30" />
        <Stat n={s.answersTotal} label="ответов всего" />
      </div>
      {s.assumedCards > 0 && (
        <p className="muted small">
          В карточках учтено {s.assumedCards} элементов, которые засчитаны при выборе начального уровня: они не считаются как «выучено за время обучения».
        </p>
      )}

      <section>
        <h2>По уровням</h2>
        {s.levels.map((l) => (
          <div key={l.level} className="progress-row">
            <span className="progress-label">N{l.level}</span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${l.total ? (l.learned / l.total) * 100 : 0}%` }} />
            </div>
            <span className="muted small">
              {l.learned} из {l.total}
            </span>
          </div>
        ))}
      </section>

      <section>
        <h2>Активность за 30 дней</h2>
        <div className="bars" role="img" aria-label="Ответы по дням за 30 дней">
          {s.daily.map((d) => (
            <div key={d.day} className="bar-col" title={`${fmtDay(d.day)}: ${d.n} ответов, верно ${d.ok}`}>
              <div className="bar" style={{ height: `${(d.n / maxDaily) * 100}%` }}>
                <div className="bar-ok" style={{ height: d.n ? `${(d.ok / d.n) * 100}%` : 0 }} />
              </div>
            </div>
          ))}
        </div>
        <div className="bars-axis muted small">
          <span>{fmtDay(s.daily[0].day)}</span>
          <span>макс. {maxDaily} в день · зелёное — верные</span>
          <span>{fmtDay(s.daily[s.daily.length - 1].day)}</span>
        </div>
      </section>

      <section>
        <h2>Точность по неделям</h2>
        {s.weekly.map((w) => (
          <div key={w.start} className="progress-row">
            <span className="progress-label">с {fmtDay(w.start)}</span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${pct(w)}%` }} />
            </div>
            <span className="muted small">{w.n ? `${pct(w)}% из ${w.n}` : 'нет ответов'}</span>
          </div>
        ))}
      </section>

      <section>
        <h2>Точность по тренажёрам (30 дней)</h2>
        {s.byExercise.length === 0 && <p className="muted">Нет ответов.</p>}
        {s.byExercise.map((e) => (
          <div key={e.kind} className="progress-row">
            <span className="progress-label wide">{kindTitle(e.kind)}</span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${pct(e)}%` }} />
            </div>
            <span className="muted small">
              {pct(e)}% из {e.n}
            </span>
          </div>
        ))}
      </section>

      <section>
        <h2>Темп</h2>
        <p>
          Новых элементов по неделям (последние 4, от старой к новой): <strong>{s.learnedPerWeek.join(' · ')}</strong>. В среднем {pace.toFixed(1)} в неделю.
        </p>
        <p className="muted small">Считаются только пройденные уроки, без засчитанных при выборе уровня.</p>
      </section>

      <section>
        <h2>Нагрузка повторений</h2>
        <p>
          Можно повторять прямо сейчас: <strong>{s.dueNow}</strong>
        </p>
        <div className="bars forecast">
          {s.forecast.map((n, i) => (
            <div key={i} className="bar-col" title={`${i < 2 ? WEEKDAYS[i] : `через ${i} дн.`}: ${n}`}>
              <div className="bar" style={{ height: `${(n / maxForecast) * 100}%` }}>
                <div className="bar-ok" style={{ height: '100%' }} />
              </div>
            </div>
          ))}
        </div>
        <div className="bars-nums muted small">
          {s.forecast.map((n, i) => (
            <span key={i}>{n}</span>
          ))}
        </div>
        <div className="bars-axis muted small">
          <span>сегодня (с просроченными)</span>
          <span>через 6 дней</span>
        </div>
      </section>

      {s.weak.length > 0 && (
        <section>
          <h2>Проблемные элементы (30 дней)</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Элемент</th>
                  <th>Верно</th>
                  <th>Ответов</th>
                  <th>Забыто раз</th>
                </tr>
              </thead>
              <tbody>
                {s.weak.map((w) => (
                  <tr key={w.id}>
                    <td>
                      <Link to={itemLink(w.id)} className="jp">
                        {w.id.slice(2)}
                      </Link>
                    </td>
                    <td>{pct(w)}%</td>
                    <td>{w.n}</td>
                    <td>{w.lapses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {s.confusions.length > 0 && (
        <section>
          <h2>Чаще всего путает</h2>
          <div className="confusions">
            {s.confusions.map((c) => (
              <div key={`${c.target}${c.chosen}`} className="confusion">
                <Link to={`/kanji/${encodeURIComponent(c.target)}`} className="jp">
                  {c.target}
                </Link>
                <span className="muted">≠</span>
                <Link to={`/kanji/${encodeURIComponent(c.chosen)}`} className="jp">
                  {c.chosen}
                </Link>
                <span className="muted small">×{c.count}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="muted small">
        Подробные данные читаются за последние {logDays} дней ({data.logs.length} из {data.logsTotal} ответов). Время суток и недели считаются по часовому поясу этого браузера.
      </p>
    </div>
  )
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="stat">
      <div className="stat-n">{n}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}
