import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { componentHref, componentMeaning, useStore } from '../data/store'
import type { Kanji } from '../data/types'
import type { Outcome } from '../learning/srs'
import { Glyph } from '../components/Glyph'

export interface TrainerProps<E> {
  exercise: E
  kanji: Kanji
  onDone: (outcome: Outcome) => void
}

/** Kanji or component with its meaning, linking to its page. */
export function Brief({ ch, big }: { ch: string; big?: boolean }) {
  const store = useStore()
  const href = componentHref(store, ch)
  const body = (
    <>
      <Glyph ch={ch} className={big ? 'glyph-lg' : 'glyph-sm'} />
      <span className="brief-meaning">{componentMeaning(store, ch)}</span>
    </>
  )
  return href ? (
    <Link to={href} className="brief" target="_blank">
      {body}
    </Link>
  ) : (
    <span className="brief">{body}</span>
  )
}

/** 亻 «человек» + 木 «дерево» = 休 «отдыхать» */
export function Formula({ kanji }: { kanji: Kanji }) {
  const store = useStore()
  if (kanji.parts.length < 2) return null
  return (
    <div className="formula">
      {kanji.parts.map((p, i) => (
        <span key={i} className="formula-part">
          {i > 0 && <span className="op">+</span>}
          <Glyph ch={p.el} className="glyph-sm" />
          <small>{componentMeaning(store, p.el)}</small>
        </span>
      ))}
      <span className="op">=</span>
      <span className="formula-part">
        <Glyph ch={kanji.ch} className="glyph-sm" />
        <small>{kanji.meanings[0]}</small>
      </span>
    </div>
  )
}

/** Grid columns that avoid a lonely last row: 4 → 2×2, 5–6 → 3×2. */
export const optionColumns = (n: number) => ({ gridTemplateColumns: `repeat(${n === 4 || n <= 2 ? Math.min(n, 2) : 3}, minmax(0, 1fr))` })

/** Digits 1..9 pick an option on desktop. */
export function useOptionKeys(options: string[], onPick: (c: string) => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (n >= 1 && n <= options.length) onPick(options[n - 1])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [options, onPick, enabled])
}
