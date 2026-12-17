import { useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../data/store'

interface Props {
  ch: string
  /** explicit strokes, e.g. a sub-component cut out of a kanji */
  paths?: string[]
  className?: string
  /** change to replay stroke-order animation */
  animateKey?: number
}

/**
 * Draws a kanji or component from its KanjiVG strokes, scaled to fit. Component strokes taken
 * from a host kanji sit off-centre, so the view box is fitted to the actual stroke bounds.
 */
export function Glyph({ ch, paths: explicit, className, animateKey }: Props) {
  const store = useStore()
  const full = !explicit && store.kanjiBy.has(ch)
  const paths = explicit ?? store.kanjiBy.get(ch)?.paths ?? store.radicalBy.get(ch)?.paths
  const gRef = useRef<SVGGElement>(null)
  const [box, setBox] = useState('0 0 109 109')

  useLayoutEffect(() => {
    if (!gRef.current || full) return
    const b = gRef.current.getBBox()
    const size = Math.max(b.width, b.height, 30) + 16
    setBox(`${b.x + b.width / 2 - size / 2} ${b.y + b.height / 2 - size / 2} ${size} ${size}`)
  }, [ch, full, paths])

  if (!paths?.length) return <span className={`glyph-text jp ${className ?? ''}`}>{ch}</span>
  return (
    <svg viewBox={box} className={`glyph ${className ?? ''}`} aria-label={ch} role="img">
      <g ref={gRef} key={animateKey ?? 0}>
        {paths.map((d, i) =>
          animateKey ? (
            <path key={i} d={d} className="stroke stroke-normal animated" pathLength={1} style={{ animationDelay: `${i * 0.57}s`, animationDuration: '0.45s' }} />
          ) : (
            <path key={i} d={d} className="stroke stroke-normal" />
          ),
        )}
      </g>
    </svg>
  )
}
