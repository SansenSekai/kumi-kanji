import { useState } from 'react'
import type { StrokeExercise } from '../learning/exercises'
import type { Outcome } from '../learning/srs'
import { useSettings } from '../learning/settings'
import { componentMeaning, useStore } from '../data/store'
import { DrawingPad } from '../strokes/DrawingPad'
import { StrokeLayer, type StrokeLook } from '../strokes/KanjiSvg'
import { matchStroke, samplePath, type Pt } from '../strokes/matcher'
import { Readings } from '../components/Furigana'
import { Result } from '../components/Result'
import { Formula, type TrainerProps } from './common'

/** wrong attempts on one stroke before its outline is shown */
const HINT_AFTER = 2

const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'черту' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'черты' : 'черт')

export function StrokeComplete({ exercise: ex, kanji, onDone }: TrainerProps<StrokeExercise>) {
  const store = useStore()
  const { strokeTolerance } = useSettings()
  const [step, setStep] = useState(0)
  const [strokeMistakes, setStrokeMistakes] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [hinted, setHinted] = useState(false)
  const [showGhost, setShowGhost] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [failed, setFailed] = useState<Pt[] | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  const hidden = ex.hidden
  const finished = outcome != null
  const current = hidden[step]

  const look = (i: number): StrokeLook => {
    const h = hidden.indexOf(i)
    if (h < 0) return 'normal'
    if (h < step || finished) return 'done'
    if (h === step && showGhost) return 'ghost'
    return 'hidden'
  }

  const advance = () => {
    const next = step + 1
    setStep(next)
    setStrokeMistakes(0)
    setShowGhost(false)
    if (next >= hidden.length) setOutcome({ correct: true, mistakes, hinted })
  }

  const onStroke = (pts: Pt[]) => {
    if (finished) return
    const res = matchStroke(pts, samplePath(kanji.paths[current]), strokeTolerance)
    if (res.ok) {
      setMessage(null)
      advance()
      return
    }
    const laterMatch = hidden.slice(step + 1).find((i) => matchStroke(pts, samplePath(kanji.paths[i]), strokeTolerance).ok)
    setMessage(laterMatch != null ? `Черта верная, но порядок другой: сейчас нужна черта №${current + 1}` : (res.reason ?? 'Не то'))
    setFailed(pts)
    setTimeout(() => setFailed(null), 700)
    setMistakes((m) => m + 1)
    const sm = strokeMistakes + 1
    setStrokeMistakes(sm)
    if (sm >= HINT_AFTER && !showGhost) {
      setShowGhost(true)
      setHinted(true)
    }
  }

  const giveUp = () => setOutcome({ correct: false, mistakes: mistakes + 1, hinted: true })

  const task = ex.part
    ? <>Допишите компонент <b>«{componentMeaning(store, ex.part)}»</b></>
    : <>Допишите {hidden.length} {plural(hidden.length)}</>

  return (
    <div className="trainer stroke">
      <div className="prompt-label">{task}</div>
      <div className="prompt-main">
        <span className="translation">«{kanji.meanings.join(', ')}»</span>
        <Readings on={kanji.on} kun={kanji.kun} max={2} />
      </div>

      <div className="pad-wrap">
        <DrawingPad onStroke={onStroke} disabled={finished}>
          <StrokeLayer paths={kanji.paths} look={look} animateKey={showGhost ? `g${step}` : finished ? 'fin' : null} animateOnly={finished ? hidden : showGhost ? [current] : []} />
          {failed && <polyline className="ink ink-wrong" points={failed.map((p) => `${p.x},${p.y}`).join(' ')} />}
        </DrawingPad>
        {!finished && (
          <div className="pad-status">
            Черта {Math.min(step + 1, hidden.length)} из {hidden.length}
            {ex.part ? '' : ` · №${current + 1} в порядке написания`}
          </div>
        )}
      </div>

      {message && !finished && <div className="hint-msg">{message}</div>}

      {!finished && (
        <div className="row">
          {!showGhost && (
            <button className="btn ghost small" onClick={() => { setShowGhost(true); setHinted(true) }}>
              Показать черту
            </button>
          )}
          <button className="btn ghost small" onClick={giveUp}>
            Сдаться
          </button>
        </div>
      )}

      {outcome && (
        <Result outcome={outcome} onNext={() => onDone(outcome)}>
          <div className="answer-kanji">
            <span className="jp big">{kanji.ch}</span> — {kanji.meanings.join(', ')}
          </div>
          <Formula kanji={kanji} />
        </Result>
      )}
    </div>
  )
}
