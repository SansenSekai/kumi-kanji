import { useCallback, useState } from 'react'
import type { LookAlikeExercise } from '../learning/exercises'
import { recordConfusion, type Outcome } from '../learning/srs'
import { useStore } from '../data/store'
import { Readings } from '../components/Furigana'
import { Result } from '../components/Result'
import { Formula, optionColumns, useOptionKeys, type TrainerProps } from './common'
import { Link } from 'react-router-dom'

const MAX_WRONG = 2

export function LookAlike({ exercise: ex, kanji, onDone }: TrainerProps<LookAlikeExercise>) {
  const store = useStore()
  const [wrong, setWrong] = useState<string[]>([])
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const finished = outcome != null

  const pick = useCallback(
    (c: string) => {
      if (finished || wrong.includes(c)) return
      if (c === ex.target) {
        setOutcome({ correct: true, mistakes: wrong.length, hinted: false })
        return
      }
      void recordConfusion(ex.target, c)
      const next = [...wrong, c]
      setWrong(next)
      if (next.length >= MAX_WRONG) setOutcome({ correct: false, mistakes: next.length, hinted: true })
    },
    [ex.target, finished, wrong],
  )
  useOptionKeys(ex.options, pick, !finished)

  return (
    <div className="trainer lookalike">
      <div className="prompt-label">Какой кандзи означает</div>
      <div className="prompt-main">
        <span className="translation">«{kanji.meanings.join(', ')}»</span>
        {ex.word ? (
          <div className="muted">
            как в слове <span className="jp">{ex.word.reading}</span> — {ex.word.meaning}
          </div>
        ) : (
          <Readings on={kanji.on} kun={kanji.kun} max={2} />
        )}
      </div>

      <div className="options big" style={optionColumns(ex.options.length)}>
        {ex.options.map((c, i) => (
          <button
            key={c}
            className={`option jp ${wrong.includes(c) ? 'wrong' : ''} ${finished && c === ex.target ? 'right' : ''}`}
            onClick={() => pick(c)}
            disabled={finished || wrong.includes(c)}
          >
            <span className="key">{i + 1}</span>
            {c}
            {finished && <small className="option-meaning">{store.kanjiBy.get(c)?.meanings[0]}</small>}
          </button>
        ))}
      </div>

      {outcome && (
        <Result outcome={outcome} onNext={() => onDone(outcome)}>
          <div className="compare">
            {ex.options.map((c) => {
              const k = store.kanjiBy.get(c)!
              return (
                <div key={c} className={`compare-row ${c === ex.target ? 'target' : ''}`}>
                  <Link to={`/kanji/${encodeURIComponent(c)}`} target="_blank" className="jp big">
                    {c}
                  </Link>
                  <div>
                    <div>{k.meanings.join(', ')}</div>
                    {k.parts.length >= 2 ? <Formula kanji={k} /> : <div className="muted">простой кандзи</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </Result>
      )}
    </div>
  )
}
