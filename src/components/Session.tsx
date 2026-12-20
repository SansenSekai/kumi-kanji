import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import type { Kanji } from '../data/types'
import { db, type ItemId } from '../db/db'
import { buildExercise, exerciseForItem, TRAINERS, type BuildContext, type Exercise, type TrainerKind } from '../learning/exercises'
import { parseId } from '../learning/curriculum'
import { confusionsFor, grade, log, ratingOf, Rating, type Outcome } from '../learning/srs'
import { ExerciseView } from '../trainers/ExerciseView'
import { Glyph } from './Glyph'

export interface SessionItem {
  id: ItemId
  /** force a trainer; otherwise one is picked for the item */
  kind?: TrainerKind
  /** the word (`word` and `gap` trainers) or sentence (`gap`) to use, when the caller has chosen it */
  wordId?: string
  sentenceId?: number
}

export type SessionMode = 'review' | 'practice' | 'lesson'

interface Props {
  items: SessionItem[]
  mode: SessionMode
  /** called once all items are done; outcome per item is the first attempt */
  onFinish?: (results: Map<ItemId, Outcome>) => void
  /** content shown under the summary */
  summaryActions?: React.ReactNode
}

interface Current {
  item: SessionItem
  exercise: Exercise
  kanji: Kanji
  key: number
}

const levelFromStability = (s: number | undefined) => (s == null || s < 1 ? 0 : s < 7 ? 1 : s < 30 ? 2 : 3)

export function Session({ items, mode, onFinish, summaryActions }: Props) {
  const store = useStore()
  const [queue, setQueue] = useState<SessionItem[]>(items)
  const [pos, setPos] = useState(0)
  const [current, setCurrent] = useState<Current | null>(null)
  const [results, setResults] = useState<Map<ItemId, Outcome>>(new Map())
  const [lastKind, setLastKind] = useState<TrainerKind | undefined>()
  const [lastHost, setLastHost] = useState<string | undefined>()

  const done = pos >= queue.length

  useEffect(() => {
    if (done) return
    let cancelled = false
    const item = queue[pos]
    ;(async () => {
      const learnedKanji = await db.cards.where('type').equals('k').primaryKeys()
      const card = await db.cards.get(item.id)
      const { type, ch } = parseId(item.id)
      const known = new Set(learnedKanji.map((id) => id.slice(2)))
      // in a lesson the learner has just seen all of its kanji, so words made of them are fair game
      if (mode === 'lesson') for (const q of queue) if (q.id.startsWith('k:')) known.add(q.id.slice(2))
      const ctx: BuildContext = {
        store,
        known,
        confusions: type === 'k' ? await confusionsFor(ch) : [],
        level: mode === 'lesson' ? 0 : levelFromStability(card?.stability),
        wordId: item.wordId,
        sentenceId: item.sentenceId,
      }
      let exercise: Exercise
      let kanji: Kanji
      if (item.kind && type === 'k') {
        kanji = store.kanjiBy.get(ch)!
        exercise = buildExercise(ctx, item.kind, kanji)
      } else {
        ;({ exercise, kanji } = exerciseForItem(ctx, item.id, { avoid: lastKind, avoidHost: lastHost, lesson: mode === 'lesson' }))
      }
      if (!cancelled) setCurrent({ item, exercise, kanji, key: pos })
    })()
    return () => {
      cancelled = true
    }
  }, [pos, queue, done, store, mode, lastKind, lastHost])

  // results are final once done, so this fires exactly once per session
  useEffect(() => {
    if (done && onFinish) onFinish(results)
  }, [done])

  const onDone = async (outcome: Outcome) => {
    if (!current) return
    const { item, exercise } = current
    const first = !results.has(item.id)
    if (first) setResults(new Map(results).set(item.id, outcome))
    if (mode === 'review' && first) await grade(item.id, exercise.kind, outcome)
    else if (mode !== 'lesson') await log(item.id, exercise.kind, outcome)
    // failed items come back once at the end of the session
    if (first && ratingOf(outcome) === Rating.Again) setQueue((q) => [...q, item])
    setLastKind(exercise.kind)
    setLastHost(current.kanji.ch)
    setCurrent(null)
    setPos((p) => p + 1)
  }

  if (!items.length) return <div className="empty">Нечего повторять.</div>

  if (done) {
    const list = [...results]
    const good = list.filter(([, o]) => ratingOf(o) !== Rating.Again).length
    return (
      <div className="summary">
        <h2>Готово!</h2>
        <p>
          Без ошибок или с небольшими ошибками: {good} из {list.length}
        </p>
        <div className="summary-items">
          {list.map(([id, o]) => {
            const { ch } = parseId(id)
            const r = ratingOf(o)
            const href = id.startsWith('k:') ? `/kanji/${encodeURIComponent(ch)}` : `/radical/${encodeURIComponent(ch)}`
            return (
              <Link key={id} to={href} className={`summary-item r${r}`}>
                <Glyph ch={ch} className="glyph-sm" />
              </Link>
            )
          })}
        </div>
        {summaryActions}
      </div>
    )
  }

  const kindTitle = current && TRAINERS.find((t) => t.kind === current.exercise.kind)?.title
  return (
    <div className="session">
      <div className="session-top">
        <div className="progress">
          <div className="progress-bar" style={{ width: `${(pos / queue.length) * 100}%` }} />
        </div>
        <div className="session-meta">
          <span>
            {pos + 1} / {queue.length}
          </span>
          {kindTitle && <span className="muted">{kindTitle}</span>}
          {current?.item.id.startsWith('r:') && <span className="tag">радикал</span>}
        </div>
      </div>
      {current ? <ExerciseView key={current.key} exercise={current.exercise} kanji={current.kanji} onDone={onDone} /> : <div className="loading">…</div>}
    </div>
  )
}
