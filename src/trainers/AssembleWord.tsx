import { useState } from 'react'
import type { WordExercise } from '../learning/exercises'
import { recordConfusion, type Outcome } from '../learning/srs'
import { useSettings } from '../learning/settings'
import { componentMeaning, useStore } from '../data/store'
import { Glyph } from '../components/Glyph'
import { Furigana } from '../components/Furigana'
import { Result } from '../components/Result'
import { Brief, type TrainerProps } from './common'

const MAX_WRONG = 3

type Cell = { slot: number } | { text: string }

export function AssembleWord({ exercise: ex, onDone }: TrainerProps<WordExercise>) {
  const store = useStore()
  const { furigana } = useSettings()
  const [slots, setSlots] = useState<(string | null)[]>(() => ex.answer.map(() => null))
  const [wrong, setWrong] = useState<number[]>([])
  const [locked, setLocked] = useState(false)
  const [attempts, setAttempts] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const finished = outcome != null

  const check = (sel: (string | null)[]) => {
    const bad = sel.map((c, i) => (c === ex.answer[i] ? -1 : i)).filter((i) => i >= 0)
    if (!bad.length) {
      setOutcome({ correct: true, mistakes: attempts, hinted: false })
      return
    }
    const a = attempts + 1
    setAttempts(a)
    setWrong(bad)
    for (const i of bad) void recordConfusion(ex.answer[i], sel[i]!)
    if (a >= MAX_WRONG) {
      setSlots(ex.answer)
      setWrong([])
      setOutcome({ correct: false, mistakes: a, hinted: true })
      return
    }
    // let the learner see which slots are wrong, then clear only those
    setLocked(true)
    setTimeout(() => {
      setSlots((s) => s.map((c, i) => (bad.includes(i) ? null : c)))
      setWrong([])
      setLocked(false)
    }, 700)
  }

  const place = (c: string) => {
    const at = slots.indexOf(null)
    if (at < 0) return
    const next = slots.map((x, i) => (i === at ? c : x))
    setSlots(next)
    if (next.every((x) => x != null)) check(next)
  }

  const tapTile = (c: string) => {
    if (finished || locked) return
    if (slots.includes(c)) setSlots(slots.map((x) => (x === c ? null : x)))
    else place(c)
  }

  const tapSlot = (i: number) => {
    if (finished || locked || slots[i] == null) return
    setSlots(slots.map((x, j) => (j === i ? null : x)))
  }

  // one slot per kanji, kana stay in place; furigana of the whole segment sits above its slots
  let n = 0
  const segs = ex.word.segs.map((s) => ({
    reading: s.r,
    cells: [...s.t].map((ch): Cell => (store.kanjiBy.has(ch) ? { slot: n++ } : { text: ch })),
  }))

  return (
    <div className="trainer word">
      <div className="prompt-label">Составьте слово из кандзи</div>
      <div className="prompt-main">
        <span className="translation">«{ex.word.meaning}»</span>
      </div>

      <div className="wordslots jp">
        {segs.map((s, i) => (
          <div key={i} className="wseg">
            <div className="wseg-r">{s.reading && (furigana || finished) ? s.reading : '\u00a0'}</div>
            <div className="wseg-body">
              {s.cells.map((cell, j) =>
                'text' in cell ? (
                  <span key={j} className="wseg-kana">
                    {cell.text}
                  </span>
                ) : (
                  <button
                    key={j}
                    className={`slot sm ${slots[cell.slot] ? 'filled' : ''} ${wrong.includes(cell.slot) ? 'wrong' : ''} ${finished && outcome?.correct ? 'right' : ''}`}
                    onClick={() => tapSlot(cell.slot)}
                    disabled={finished}
                    aria-label={`Кандзи ${cell.slot + 1}`}
                  >
                    {slots[cell.slot] ? <Glyph ch={slots[cell.slot]!} className="glyph-md" /> : <span className="slot-empty">?</span>}
                  </button>
                ),
              )}
            </div>
          </div>
        ))}
      </div>

      {!finished && (
        <div className="tiles">
          {ex.tiles.map((c) => (
            <button key={c} className={`tile ${slots.includes(c) ? 'selected' : ''}`} onClick={() => tapTile(c)}>
              <Glyph ch={c} className="glyph-md" />
              {ex.labels && <small>{componentMeaning(store, c)}</small>}
            </button>
          ))}
        </div>
      )}

      {outcome && (
        <Result outcome={outcome} onNext={() => onDone(outcome)}>
          <div className="answer-word">
            <Furigana word={ex.word} />
            <span> — {ex.word.meaning}</span>
          </div>
          <div className="briefs">
            {ex.answer.map((c) => (
              <Brief key={c} ch={c} />
            ))}
          </div>
        </Result>
      )}
    </div>
  )
}
