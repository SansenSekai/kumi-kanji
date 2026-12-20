import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../data/store'
import type { ItemId } from '../db/db'
import { kanjiId, nextLessonItems, parseId } from '../learning/curriculum'
import { pickLessonTasks } from '../learning/exercises'
import { learn, learnedIds } from '../learning/srs'
import { useSettings } from '../learning/settings'
import { Session, type SessionItem } from '../components/Session'
import { KanjiDetails } from './KanjiPage'
import { RadicalDetails } from './RadicalPage'
import { Glyph } from '../components/Glyph'
import { useSwipe } from '../components/useSwipe'

type Stage = 'intro' | 'quiz' | 'done'

/** Word-building tasks added to a lesson check (on top of one check per item). */
const MAX_WORD_TASKS = 3

export function LessonPage() {
  const store = useStore()
  const { lessonSize } = useSettings()
  const [items, setItems] = useState<ItemId[] | null>(null)
  const [learned, setLearned] = useState<Set<string>>(new Set())
  const [stage, setStage] = useState<Stage>('intro')
  const [idx, setIdx] = useState(0)
  const [round, setRound] = useState(0)
  const [saveError, setSaveError] = useState(false)

  useEffect(() => {
    learnedIds().then((learned) => {
      setLearned(learned)
      setItems(nextLessonItems(store, learned, lessonSize))
      setStage('intro')
      setIdx(0)
      setSaveError(false)
    })
  }, [store, lessonSize, round])

  // on a phone: swipe through the kanji of the lesson. The last one still needs the button, because the check
  // that follows cannot be left again.
  useSwipe(
    {
      onLeft: () => {
        if (items && idx + 1 < items.length) {
          setIdx(idx + 1)
          window.scrollTo(0, 0)
        }
      },
      onRight: () => {
        if (idx > 0) {
          setIdx(idx - 1)
          window.scrollTo(0, 0)
        }
      },
    },
    stage === 'intro',
  )

  if (!items) return <div className="loading">…</div>
  if (!items.length) {
    return (
      <div className="empty">
        <h2>Все кандзи N5–N4 пройдены!</h2>
        <p>
          Продолжайте <Link to="/review">повторение</Link> и <Link to="/practice">тренажёры</Link>.
        </p>
      </div>
    )
  }

  if (stage === 'intro') {
    const id = items[idx]
    const { type, ch } = parseId(id)
    const next = () => {
      if (idx + 1 < items.length) {
        setIdx(idx + 1)
        window.scrollTo(0, 0)
      } else setStage('quiz')
    }
    return (
      <div className="lesson">
        <div className="lesson-steps">
          {items.map((it, i) => (
            <button key={it} className={`step ${i === idx ? 'active' : ''} ${i < idx ? 'seen' : ''}`} onClick={() => setIdx(i)}>
              <Glyph ch={parseId(it).ch} className="glyph-sm" />
            </button>
          ))}
        </div>
        <div className="lesson-kind">{type === 'r' ? 'Новый радикал' : 'Новый кандзи'}</div>
        {type === 'r' ? <RadicalDetails key={id} r={store.radicalBy.get(ch)!} /> : <KanjiDetails key={id} k={store.kanjiBy.get(ch)!} compact />}
        <div className="lesson-nav">
          {idx > 0 && (
            <button className="btn" onClick={() => { setIdx(idx - 1); window.scrollTo(0, 0) }}>
              Назад
            </button>
          )}
          <button className="btn primary" onClick={next}>
            {idx + 1 < items.length ? 'Дальше' : 'Проверить себя'}
          </button>
        </div>
      </div>
    )
  }

  // quiz: a radical is drawn inside a kanji, a kanji is assembled from its parts when possible
  const base: SessionItem[] = items.map((id) => {
    const { type, ch } = parseId(id)
    if (type === 'r') return { id }
    const k = store.kanjiBy.get(ch)!
    return { id, kind: k.parts.length >= 2 ? 'assemble' : 'stroke' }
  })
  // then a few words made of the kanji just seen and the ones learned earlier; their result is not graded
  const known = new Set([...learned, ...items].filter((id) => id.startsWith('k:')).map((id) => id.slice(2)))
  // each task gets a different word or sentence (one word can fit several of the kanji, e.g. 山川)
  const kanjiOfLesson = items.filter((id) => id.startsWith('k:')).map((id) => store.kanjiBy.get(parseId(id).ch)!)
  const words: SessionItem[] = pickLessonTasks({ store, known }, kanjiOfLesson, MAX_WORD_TASKS).map((t) => ({
    id: kanjiId(t.ch),
    kind: t.kind,
    wordId: t.wordId,
    sentenceId: t.sentenceId,
  }))
  const quiz = [...base, ...words]

  return (
    <div className="lesson">
      <Session
        key={items.join()}
        items={quiz}
        mode="lesson"
        onFinish={async (results) => {
          try {
            for (const id of items) await learn(id, results.get(id) ?? { correct: true, mistakes: 0, hinted: false })
            setStage('done')
          } catch (e) {
            console.error(e)
            setSaveError(true)
          }
        }}
        summaryActions={
          <>
            {saveError && <p className="form-error">Не удалось сохранить прогресс этого урока. Обновите страницу и попробуйте ещё раз.</p>}
            <div className="row center">
              <button className="btn primary" onClick={() => setRound((r) => r + 1)} disabled={stage !== 'done'}>
                Следующий урок
              </button>
              <Link to="/" className="btn">
                На главную
              </Link>
            </div>
          </>
        }
      />
    </div>
  )
}
