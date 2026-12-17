import { useCallback, useState } from 'react'
import type { GapExercise } from '../learning/exercises'
import { recordConfusion, type Outcome } from '../learning/srs'
import { useSettings } from '../learning/settings'
import { Furigana } from '../components/Furigana'
import { Result } from '../components/Result'
import { Brief, optionColumns, useOptionKeys, type TrainerProps } from './common'

const MAX_WRONG = 2

export function GapFill({ exercise: ex, kanji, onDone }: TrainerProps<GapExercise>) {
  const settings = useSettings()
  const [wrong, setWrong] = useState<string[]>([])
  const [readingShown, setReadingShown] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const finished = outcome != null

  const pick = useCallback(
    (c: string) => {
      if (finished || wrong.includes(c)) return
      if (c === ex.target) {
        setOutcome({ correct: true, mistakes: wrong.length + (readingShown ? 1 : 0), hinted: false })
        return
      }
      void recordConfusion(ex.target, c)
      const next = [...wrong, c]
      setWrong(next)
      if (next.length >= MAX_WRONG) setOutcome({ correct: false, mistakes: next.length, hinted: true })
    },
    [ex.target, finished, readingShown, wrong],
  )
  useOptionKeys(ex.options, pick, !finished)

  const blankContent = finished ? <span className="filled">{ex.target}</span> : '？'

  return (
    <div className="trainer gap">
      <div className="prompt-label">Вставьте пропущенный кандзи</div>
      <div className="translation">«{ex.translation}»</div>

      <div className="gap-text">
        {ex.word ? (
          <Furigana
            word={ex.word}
            blank={ex.target}
            blankContent={blankContent}
            showReading={settings.furigana}
            revealBlankReading={readingShown || finished}
          />
        ) : (
          <span className="jp sentence">
            {ex.before}
            <span className="blank">{blankContent}</span>
            {ex.after}
          </span>
        )}
      </div>

      {!finished && ex.reading && !readingShown && (
        <button className="btn ghost small" onClick={() => setReadingShown(true)}>
          Подсказка: чтение
        </button>
      )}

      <div className="options" style={optionColumns(ex.options.length)}>
        {ex.options.map((c, i) => (
          <button
            key={c}
            className={`option jp ${wrong.includes(c) ? 'wrong' : ''} ${finished && c === ex.target ? 'right' : ''}`}
            onClick={() => pick(c)}
            disabled={finished || wrong.includes(c)}
          >
            <span className="key">{i + 1}</span>
            {c}
          </button>
        ))}
      </div>

      {outcome && (
        <Result outcome={outcome} onNext={() => onDone(outcome)}>
          {ex.word && (
            <div className="answer-word">
              <Furigana word={ex.word} highlight={ex.target} />
              <span> — {ex.word.meaning}</span>
              {ex.reading && (
                <div className="muted">
                  {kanji.ch} здесь читается <span className="jp">{ex.reading}</span>
                  {ex.word.segs.find((s) => s.t === kanji.ch)?.k === 'on' ? ' (он)' : ex.word.segs.find((s) => s.t === kanji.ch)?.k === 'kun' ? ' (кун)' : ''}
                </div>
              )}
            </div>
          )}
          {ex.sentence && (
            <div className="answer-word">
              <span className="jp">{ex.sentence.jp}</span>
            </div>
          )}
          <div className="briefs">
            <Brief ch={ex.target} />
            {wrong.map((c) => (
              <Brief key={c} ch={c} />
            ))}
          </div>
        </Result>
      )}
    </div>
  )
}
