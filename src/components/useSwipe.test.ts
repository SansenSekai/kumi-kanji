import { describe, expect, it } from 'vitest'
import { swipeDirection } from './useSwipe'

describe('swipeDirection', () => {
  it('a long quick horizontal move is a swipe', () => {
    expect(swipeDirection(-120, 10, 200)).toBe('left')
    expect(swipeDirection(120, -15, 200)).toBe('right')
  })

  it('short moves, taps and slow drags are not', () => {
    expect(swipeDirection(-30, 0, 100)).toBeNull()
    expect(swipeDirection(0, 0, 50)).toBeNull()
    expect(swipeDirection(-200, 0, 1500)).toBeNull()
  })

  it('a mostly vertical move is a scroll, not a swipe', () => {
    expect(swipeDirection(-100, 90, 300)).toBeNull()
    expect(swipeDirection(100, -200, 300)).toBeNull()
  })
})