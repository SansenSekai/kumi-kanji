import { useRef, useState, type ReactNode } from 'react'
import type { Pt } from './matcher'
import { Grid } from './KanjiSvg'

interface Props {
  /** background layers in KanjiVG coordinates */
  children?: ReactNode
  onStroke: (points: Pt[]) => void
  disabled?: boolean
  className?: string
}

/** Square SVG pad that captures mouse, touch and pen strokes in 0..109 coordinates. */
export function DrawingPad({ children, onStroke, disabled, className }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [points, setPoints] = useState<Pt[] | null>(null)
  const pointsRef = useRef<Pt[] | null>(null)

  const toLocal = (e: React.PointerEvent): Pt => {
    const svg = svgRef.current!
    const m = svg.getScreenCTM()!.inverse()
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m)
    return { x: p.x, y: p.y }
  }

  const finish = () => {
    const pts = pointsRef.current
    pointsRef.current = null
    setPoints(null)
    if (pts && pts.length >= 2) onStroke(pts)
  }

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 109 109"
      className={`kanji-svg drawing-pad ${disabled ? 'disabled' : ''} ${className ?? ''}`}
      onPointerDown={(e) => {
        if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // synthetic pointers cannot be captured; drawing still works without capture
        }
        pointsRef.current = [toLocal(e)]
        setPoints(pointsRef.current)
      }}
      onPointerMove={(e) => {
        if (!pointsRef.current) return
        const events = 'getCoalescedEvents' in e.nativeEvent ? e.nativeEvent.getCoalescedEvents() : []
        const add = events.length
          ? events.map((ev) => toLocal({ clientX: ev.clientX, clientY: ev.clientY } as React.PointerEvent))
          : [toLocal(e)]
        pointsRef.current = [...pointsRef.current, ...add]
        setPoints(pointsRef.current)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <Grid />
      {children}
      {points && <polyline className="ink" points={points.map((p) => `${p.x},${p.y}`).join(' ')} />}
    </svg>
  )
}
