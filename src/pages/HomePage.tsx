import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useStore } from '../data/store'
import { useDueCount, useLearned } from '../data/hooks'
import { learningOrder, nextLessonItems, parseId } from '../learning/curriculum'
import { nextDue } from '../learning/srs'
import { useSettings } from '../learning/settings'
import { TRAINERS } from '../learning/exercises'
import { Glyph } from '../components/Glyph'
import { formatWhen } from './ReviewPage'

export function HomePage() {
  const store = useStore()
  const learned = useLearned()
  const due = useDueCount()
  const { lessonSize } = useSettings()
  const next = useLiveQuery(() => nextDue(), [due])

  if (!learned) return <div className="loading">…</div>
  const order = learningOrder(store)
  const remaining = order.filter((id) => !learned.has(id)).length
  const upcoming = nextLessonItems(store, learned, lessonSize)
  const kanjiLearned = store.kanji.filter((k) => learned.has(`k:${k.ch}`))
  const n5 = store.kanji.filter((k) => k.jlpt === 5)
  const n4 = store.kanji.filter((k) => k.jlpt === 4)
  const n3 = store.kanji.filter((k) => k.jlpt === 3)

  return (
    <div className="home">
      <div className="hero-cards">
        <Link to="/lessons" className={`hero-card lessons ${upcoming.length ? '' : 'disabled'}`}>
          <div className="hero-num">{remaining}</div>
          <div className="hero-label">Уроки</div>
          <div className="hero-preview">
            {upcoming.map((id) => (
              <Glyph key={id} ch={parseId(id).ch} className="glyph-xs" />
            ))}
          </div>
        </Link>
        <Link to="/review" className={`hero-card reviews ${due ? '' : 'disabled'}`}>
          <div className="hero-num">{due ?? 0}</div>
          <div className="hero-label">Повторение</div>
          <div className="muted small">{!due && next ? `следующее ${formatWhen(next)}` : due ? 'пора повторить' : 'пока ничего'}</div>
        </Link>
      </div>

      <section>
        <h2>Прогресс</h2>
        <Progress label="N5" done={n5.filter((k) => learned.has(`k:${k.ch}`)).length} total={n5.length} />
        <Progress label="N4" done={n4.filter((k) => learned.has(`k:${k.ch}`)).length} total={n4.length} />
        <Progress label="N3" done={n3.filter((k) => learned.has(`k:${k.ch}`)).length} total={n3.length} />
        <Progress label="Радикалы" done={store.radicals.filter((r) => learned.has(`r:${r.ch}`)).length} total={store.radicals.length} />
      </section>

      <section>
        <h2>Тренажёры</h2>
        <div className="cards">
          {TRAINERS.map((t) => (
            <Link key={t.kind} to={`/practice/${t.kind}`} className="card">
              <h3>{t.title}</h3>
              <p>{t.description}</p>
            </Link>
          ))}
        </div>
      </section>

      {kanjiLearned.length > 0 && (
        <section>
          <h2>Изученные кандзи</h2>
          <div className="kanji-grid small">
            {kanjiLearned.map((k) => (
              <Link key={k.ch} to={`/kanji/${encodeURIComponent(k.ch)}`} className="kanji-cell jp" title={k.meanings[0]}>
                {k.ch}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div className="progress-row">
      <span className="progress-label">{label}</span>
      <div className="progress">
        <div className="progress-bar" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <span className="muted small">
        {done} / {total}
      </span>
    </div>
  )
}
