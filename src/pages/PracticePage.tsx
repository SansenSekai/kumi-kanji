import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../data/store'
import { db } from '../db/db'
import { canBuild, shuffle, TRAINERS, type TrainerKind } from '../learning/exercises'
import { kanjiId, learningOrder } from '../learning/curriculum'
import { Session, type SessionItem } from '../components/Session'

const ROUND = 10

export function PracticeMenu() {
  return (
    <div className="practice-menu">
      <h1>Тренажёры</h1>
      <p className="muted">
        Свободная тренировка на изученных кандзи. Расписание повторений она не меняет, но ошибки запоминаются: кандзи, которые вы путаете, будут попадаться чаще.
      </p>
      <div className="cards">
        {TRAINERS.map((t) => (
          <Link key={t.kind} to={`/practice/${t.kind}`} className="card">
            <h3>{t.title}</h3>
            <p>{t.description}</p>
          </Link>
        ))}
        <Link to="/practice/mixed" className="card">
          <h3>Вперемешку</h3>
          <p>Все тренажёры по очереди</p>
        </Link>
      </div>
    </div>
  )
}

export function PracticePage() {
  const { kind = 'mixed' } = useParams()
  const [params] = useSearchParams()
  const only = params.get('k')
  const store = useStore()
  const [items, setItems] = useState<SessionItem[] | null>(null)
  const [fallback, setFallback] = useState(false)
  const [round, setRound] = useState(0)
  const trainer = kind === 'mixed' ? undefined : (kind as TrainerKind)

  useEffect(() => {
    ;(async () => {
      if (only) {
        setItems(Array.from({ length: 5 }, () => ({ id: kanjiId(only), kind: trainer })))
        return
      }
      const cards = await db.cards.where('type').equals('k').toArray()
      const ctx = { store, known: new Set(cards.map((c) => c.id.slice(2))) }
      const ok = (ch: string) => !trainer || canBuild(trainer, store.kanjiBy.get(ch)!, ctx)
      const confusions = await db.confusions.toArray()
      const confused = new Map<string, number>()
      for (const c of confusions) confused.set(c.target, (confused.get(c.target) ?? 0) + c.count)

      let pool = cards.map((c) => ({ ch: c.id.slice(2), weight: 1 / (1 + c.stability) + (confused.get(c.id.slice(2)) ?? 0) * 0.5 }))
      setFallback(pool.length === 0)
      if (!pool.length) {
        pool = learningOrder(store).filter((id) => id.startsWith('k:')).slice(0, 20).map((id) => ({ ch: id.slice(2), weight: 1 }))
      }
      pool = pool.filter((p) => ok(p.ch))
      // weighted sampling without replacement: weak and often-confused kanji come up more
      const picked = shuffle(pool)
        .map((p) => ({ ...p, key: Math.random() ** (1 / Math.max(p.weight, 0.01)) }))
        .sort((a, b) => b.key - a.key)
        .slice(0, ROUND)
      setItems(picked.map((p) => ({ id: kanjiId(p.ch), kind: trainer ?? randomKind(store.kanjiBy.get(p.ch)!, ctx) })))
    })()
  }, [store, trainer, only, round])

  const title = TRAINERS.find((t) => t.kind === trainer)?.title ?? 'Вперемешку'
  if (!items) return <div className="loading">…</div>
  return (
    <div>
      <div className="page-title">
        <Link to="/practice" className="muted">
          ← Тренажёры
        </Link>
        <h1>{title}</h1>
        {fallback && <p className="muted small">Вы ещё не прошли ни одного урока, поэтому тренируемся на первых кандзи N5.</p>}
      </div>
      {!items.length && trainer === 'word' ? (
        <div className="empty">
          <p>Для этого тренажёра пока мало материала: нужны слова из двух и более кандзи, которые вы уже прошли. Пройдите ещё несколько уроков.</p>
        </div>
      ) : (
      <Session
        key={`${kind}-${only}-${round}`}
        items={items}
        mode="practice"
        summaryActions={
          <div className="row center">
            <button className="btn primary" onClick={() => setRound((r) => r + 1)}>
              Ещё раунд
            </button>
            <Link to="/practice" className="btn">
              Другой тренажёр
            </Link>
          </div>
        }
      />
      )}
    </div>
  )
}

function randomKind(k: Parameters<typeof canBuild>[1], ctx: Parameters<typeof canBuild>[2]): TrainerKind {
  const kinds = TRAINERS.map((t) => t.kind).filter((t) => canBuild(t, k, ctx))
  return kinds[Math.floor(Math.random() * kinds.length)]
}
