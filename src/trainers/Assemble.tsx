import { useState } from 'react'
import type { AssembleExercise } from '../learning/exercises'
import type { Outcome } from '../learning/srs'
import { componentMeaning, useStore } from '../data/store'
import { Glyph } from '../components/Glyph'
import { Readings } from '../components/Furigana'
import { Result } from '../components/Result'
import { KanjiSvg, partColor, type StrokeLook } from '../strokes/KanjiSvg'
import { Formula, type TrainerProps } from './common'

const MAX_WRONG = 3

export function Assemble({ exercise: ex, kanji, onDone }: TrainerProps<AssembleExercise>) {
  const store = useStore()
  const [selected, setSelected] = useState<string[]>([])
  const [wrong, setWrong] = useState<string[]>([])
  const [attempts, setAttempts] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const finished = outcome != null

  const toggle = (c: string) => {
    if (finished) return
    setWrong([])
    const next = selected.includes(c) ? selected.filter((x) => x !== c) : [...selected, c]
    if (next.length > ex.answer.length) return
    setSelected(next)
    if (next.length === ex.answer.length) check(next)
  }

  const check = (sel: string[]) => {
    const bad = sel.filter((c) => !ex.answer.includes(c))
    if (!bad.length) {
      setOutcome({ correct: true, mistakes: attempts, hinted: false })
      return
    }
    const a = attempts + 1
    setAttempts(a)
    setWrong(bad)
    if (a >= MAX_WRONG) {
      setSelected(ex.answer)
      setOutcome({ correct: false, mistakes: a, hinted: true })
    } else {
      setTimeout(() => setSelected((s) => s.filter((c) => !bad.includes(c))), 600)
    }
  }

  // colour each component in the assembled kanji
  const partOf = (i: number) => kanji.parts.findIndex((p) => p.strokes.includes(i))
  const look = (i: number): StrokeLook => (partOf(i) >= 0 ? 'normal' : 'dim')
  const order = kanji.parts.flatMap((p) => p.strokes)

  return (
    <div className="trainer assemble">
      <div className="prompt-label">Соберите кандзи из частей</div>
      <div className="prompt-main">
        <span className="translation">«{kanji.meanings.join(', ')}»</span>
        <Readings on={kanji.on} kun={kanji.kun} max={2} />
      </div>

      <div className="slots">
        {ex.answer.map((_, i) => {
          const c = selected[i]
          return (
            <button key={i} className={`slot ${c ? 'filled' : ''} ${c && wrong.includes(c) ? 'wrong' : ''}`} onClick={() => c && toggle(c)} disabled={finished}>
              {c ? <Glyph ch={c} className="glyph-md" /> : <span className="slot-empty">?</span>}
            </button>
          )
        })}
      </div>

      {finished ? (
        <div className="assembled">
          <KanjiSvg
            paths={kanji.paths}
            look={look}
            animateKey="assemble"
            animateOnly={order}
            color={(i) => (partOf(i) >= 0 ? partColor(partOf(i)) : undefined)}
            grid={false}
          />
        </div>
      ) : (
        <div className="tiles">
          {ex.tiles.map((c) => (
            <button key={c} className={`tile ${selected.includes(c) ? 'selected' : ''} ${wrong.includes(c) ? 'wrong' : ''}`} onClick={() => toggle(c)}>
              <Glyph ch={c} className="glyph-md" />
              <small>{componentMeaning(store, c)}</small>
            </button>
          ))}
        </div>
      )}

      {outcome && (
        <Result outcome={outcome} onNext={() => onDone(outcome)}>
          <Formula kanji={kanji} />
          {kanji.mnemonic && <div className="mnemonic">{kanji.mnemonic}</div>}
        </Result>
      )}
    </div>
  )
}
