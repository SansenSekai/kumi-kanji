import { useEffect, useRef } from 'react'

export interface SwipeHandlers {
  /** finger moved right to left: "next" */
  onLeft?: () => void
  /** finger moved left to right: "back" */
  onRight?: () => void
}

/** A swipe is a mostly horizontal, quick and long enough move of one finger. */
const MIN_DISTANCE = 70
const MAX_DURATION = 800
const HORIZONTAL_RATIO = 1.8

/** Where a swipe must not start: drawing a stroke is also a drag, and fields scroll or select text. */
const NO_SWIPE = '.drawing-pad:not(.disabled), input, textarea, select, [data-no-swipe]'

/** Which way a finger move went, if it counts as a swipe at all. */
export function swipeDirection(dx: number, dy: number, ms: number): 'left' | 'right' | null {
  if (ms > MAX_DURATION || Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * HORIZONTAL_RATIO) return null
  return dx < 0 ? 'left' : 'right'
}

/**
 * Swipe left / right anywhere on the page (touch screens only, a mouse never triggers it). Only the handlers that are
 * given are used, and a swipe whose handler is missing does nothing. Pass `enabled: false` to switch it off.
 */
export function useSwipe(handlers: SwipeHandlers, enabled = true) {
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    if (!enabled) return
    let start: { x: number; y: number; t: number } | null = null

    const onStart = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null
      // a second finger (pinch) or a start on a drawing pad or a field cancels the gesture
      start = e.touches.length === 1 && !target?.closest(NO_SWIPE) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null
    }
    const onEnd = (e: TouchEvent) => {
      if (!start || e.touches.length > 0) return
      const touch = e.changedTouches[0]
      const dir = swipeDirection(touch.clientX - start.x, touch.clientY - start.y, Date.now() - start.t)
      start = null
      if (dir === 'left') latest.current.onLeft?.()
      else if (dir === 'right') latest.current.onRight?.()
    }
    const cancel = () => {
      start = null
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchend', onEnd, { passive: true })
    window.addEventListener('touchcancel', cancel, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', cancel)
    }
  }, [enabled])
}
