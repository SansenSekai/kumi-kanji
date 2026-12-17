import type { ReactNode } from 'react'

export type StrokeLook = 'normal' | 'hidden' | 'ghost' | 'hl' | 'done' | 'wrong' | 'dim'

/** distinct colours for the components of a kanji */
export const partColor = (i: number) => `var(--part-${i % 4})`

interface LayerProps {
  paths: string[]
  look?: (i: number) => StrokeLook
  /** change the key to replay the stroke-order animation; only strokes in `animateOnly` animate if given */
  animateKey?: string | number | null
  animateOnly?: number[]
  /** seconds per stroke */
  speed?: number
  numbers?: boolean
  /** per-stroke colour override, e.g. to colour components */
  color?: (i: number) => string | undefined
  onStrokeEnter?: (i: number | null) => void
}

const startPoint = (d: string) => {
  const m = d.match(/^[Mm]\s*([\d.-]+)[,\s]*([\d.-]+)/)
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 }
}

/** KanjiVG strokes as an SVG group (0..109 coordinates). */
export function StrokeLayer({ paths, look, animateKey, animateOnly, speed = 0.45, numbers, color, onStrokeEnter }: LayerProps) {
  const animating = animateKey != null
  return (
    <>
      <g key={animating ? String(animateKey) : 'static'}>
        {paths.map((d, i) => {
          const l = look?.(i) ?? 'normal'
          if (l === 'hidden') return null
          const order = animateOnly ? animateOnly.indexOf(i) : i
          const animate = animating && order >= 0
          return (
            <path
              key={i}
              d={d}
              className={`stroke stroke-${l}${animate ? ' animated' : ''}`}
              pathLength={animate ? 1 : undefined}
              style={{
                ...(animate ? { animationDelay: `${order * (speed + 0.12)}s`, animationDuration: `${speed}s` } : {}),
                ...(color?.(i) ? { stroke: color(i) } : {}),
              }}
              onPointerEnter={onStrokeEnter ? () => onStrokeEnter(i) : undefined}
            />
          )
        })}
      </g>
      {numbers && (
        <g className="stroke-numbers">
          {paths.map((d, i) => {
            if (look?.(i) === 'hidden') return null
            const p = startPoint(d)
            return (
              <text key={i} x={p.x - 4} y={p.y - 2}>
                {i + 1}
              </text>
            )
          })}
        </g>
      )}
    </>
  )
}

export function Grid() {
  return (
    <g className="grid">
      <line x1="54.5" y1="0" x2="54.5" y2="109" />
      <line x1="0" y1="54.5" x2="109" y2="54.5" />
    </g>
  )
}

interface Props extends LayerProps {
  grid?: boolean
  className?: string
  children?: ReactNode
}

export function KanjiSvg({ grid = true, className, children, onStrokeEnter, ...layer }: Props) {
  return (
    <svg viewBox="0 0 109 109" className={`kanji-svg ${className ?? ''}`} onPointerLeave={() => onStrokeEnter?.(null)}>
      {grid && <Grid />}
      <StrokeLayer {...layer} onStrokeEnter={onStrokeEnter} />
      {children}
    </svg>
  )
}
