import { useEffect, type ReactNode } from 'react'
import type { Outcome } from '../learning/srs'
import { useSwipe } from './useSwipe'

interface Props {
  outcome: Outcome
  onNext: () => void
  children?: ReactNode
}

export function Result({ outcome, onNext, children }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onNext()
      }
    }
    // let the click or key that produced the result finish first
    const t = setTimeout(() => window.addEventListener('keydown', onKey), 150)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [onNext])

  // on a phone: swipe left for "Дальше"
  useSwipe({ onLeft: onNext })

  const status = !outcome.correct || outcome.hinted ? 'bad' : outcome.mistakes ? 'meh' : 'good'
  const title = { good: 'Верно!', meh: 'Верно, но с ошибками', bad: 'Нужно повторить' }[status]
  return (
    <div className={`result result-${status}`}>
      <div className="result-title">{title}</div>
      {children && <div className="result-body">{children}</div>}
      <button className="btn primary" onClick={onNext} autoFocus>
        Дальше
      </button>
    </div>
  )
}
