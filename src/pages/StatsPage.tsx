import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { State } from 'ts-fsrs'
import { db, type ExerciseKind } from '../db/db'
import { useStore } from '../data/store'
import { TRAINERS } from '../learning/exercises'

const kindTitle = (k: ExerciseKind) => (k === 'lesson' ? 'Проверка в уроке' : TRAINERS.find((t) => t.kind === k)?.title)

const DAY = 86400000

export function StatsPage() {
  const store = useStore()

  const cards = useLiveQuery(() => db.cards.toArray(), [])
  const logs = useLiveQuery(() => db.logs.where('ts').above(Date.now() - 30 * DAY).toArray(), [])
  const confusions = useLiveQuery(() => db.confusions.orderBy('id').toArray(), [])
  if (!cards || !logs || !confusions) return <div className="loading">…</div>

  const mature = cards.filter((c) => c.state === State.Review && c.stability >= 21).length
  const learning = cards.filter((c) => c.state === State.Learning || c.state === State.Relearning).length
  const today = logs.filter((l) => l.ts > new Date().setHours(0, 0, 0, 0))

  const byKind = new Map<ExerciseKind, { n: number; ok: number }>()
  for (const l of logs) {
    const s = byKind.get(l.exercise) ?? { n: 0, ok: 0 }
    s.n++
    if (l.correct) s.ok++
    byKind.set(l.exercise, s)
  }

  // streak of consecutive days with at least one answer
  const days = new Set(logs.map((l) => new Date(l.ts).toDateString()))
  let streak = 0
  for (let d = new Date(); days.has(d.toDateString()); d = new Date(+d - DAY)) streak++

  const topConfusions = [...confusions].sort((a, b) => b.count - a.count).slice(0, 12)

  return (
    <div className="stats">
      <h1>Прогресс</h1>
      <div className="stat-cards">
        <Stat n={cards.filter((c) => c.type === 'k').length} label={`кандзи из ${store.kanji.length}`} />
        <Stat n={cards.filter((c) => c.type === 'r').length} label={`радикалов из ${store.radicals.length}`} />
        <Stat n={mature} label="закреплено (интервал ≥ 3 нед.)" />
        <Stat n={learning} label="в изучении" />
        <Stat n={today.length} label="ответов сегодня" />
        <Stat n={streak} label="дней подряд" />
      </div>

      <section>
        <h2>Точность за 30 дней</h2>
        {byKind.size === 0 && <p className="muted">Пока нет ответов.</p>}
        {[...byKind].map(([kind, s]) => (
          <div key={kind} className="progress-row">
            <span className="progress-label wide">{kindTitle(kind)}</span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${(s.ok / s.n) * 100}%` }} />
            </div>
            <span className="muted small">
              {Math.round((s.ok / s.n) * 100)}% из {s.n}
            </span>
          </div>
        ))}
      </section>

      {topConfusions.length > 0 && (
        <section>
          <h2>Чаще всего путаете</h2>
          <div className="confusions">
            {topConfusions.map((c) => (
              <div key={c.id} className="confusion">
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

      <footer className="credits muted small">
        Куми-Кандзи v{__APP_VERSION__} · <Link to="/settings">Настройки и аккаунт</Link> · <Link to="/about">О проекте, правила и источники данных</Link>
      </footer>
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
