import { describe, expect, it } from 'vitest'
import { State } from 'ts-fsrs'
import type { Store } from '../data/store'
import type { Kanji, Radical } from '../data/types'
import { itemsBeforeLevel, learningOrder } from './curriculum'
import { assumedKnownCard } from './srs'

const kanji = (ch: string, jlpt: 5 | 4 | 3, parts: string[]): Kanji => ({ ch, jlpt, parts: parts.map((el) => ({ el })) }) as unknown as Kanji
const radical = (ch: string): Radical => ({ ch }) as unknown as Radical

// textbook order: N5 日 (needs radical 一), N5 木, N4 林 (木 + 木), N3 森 (needs 林 and radical 灬), N3 月
const store = (() => {
  const k = [kanji('日', 5, ['一']), kanji('木', 5, []), kanji('林', 4, ['木']), kanji('森', 3, ['林', '灬']), kanji('月', 3, [])]
  const r = [radical('一'), radical('灬')]
  return {
    kanji: k,
    radicals: r,
    kanjiBy: new Map(k.map((x) => [x.ch, x])),
    radicalBy: new Map(r.map((x) => [x.ch, x])),
  } as unknown as Store
})()

describe('itemsBeforeLevel', () => {
  it('learning order puts components before the kanji that needs them', () => {
    expect(learningOrder(store)).toEqual(['r:一', 'k:日', 'k:木', 'k:林', 'r:灬', 'k:森', 'k:月'])
  })

  it('N5 is the very beginning: nothing is assumed known', () => {
    expect(itemsBeforeLevel(store, 5)).toEqual([])
  })

  it('N4 marks everything before the first N4 kanji', () => {
    expect(itemsBeforeLevel(store, 4)).toEqual(['r:一', 'k:日', 'k:木'])
  })

  it('N3 marks N5 and N4 but keeps radicals of the N3 kanji for the lessons', () => {
    expect(itemsBeforeLevel(store, 3)).toEqual(['r:一', 'k:日', 'k:木', 'k:林'])
  })

  it('a kanji of a higher level used as a part of a known kanji is known too, wherever it sits in the book', () => {
    const k = [kanji('日', 5, ['一']), kanji('校', 5, ['木', '交']), kanji('木', 5, []), kanji('交', 4, []), kanji('森', 3, ['木'])]
    const r = [radical('一')]
    const s = { kanji: k, radicals: r, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicalBy: new Map(r.map((x) => [x.ch, x])) } as unknown as Store
    // 交 is an N4 kanji, but it was learned as a part of the N5 kanji 校; the real N4 lessons start after it
    expect(itemsBeforeLevel(s, 4)).toEqual(['r:一', 'k:日', 'k:木', 'k:交', 'k:校'])
    expect(itemsBeforeLevel(s, 3)).toEqual(['r:一', 'k:日', 'k:木', 'k:交', 'k:校'])
  })
})

describe('assumedKnownCard', () => {
  it('looks like a reviewed card that falls due within the next month', () => {
    const now = new Date('2026-06-01T12:00:00Z')
    const day = 86400000
    for (let i = 0; i < 50; i++) {
      const c = assumedKnownCard('k:日', now)
      expect(c.id).toBe('k:日')
      expect(c.type).toBe('k')
      expect(c.state).toBe(State.Review)
      expect(c.stability).toBeGreaterThan(1)
      expect(+c.due).toBeGreaterThan(+now)
      expect(+c.due).toBeLessThanOrEqual(+now + 30 * day)
      expect(+c.last_review!).toBeLessThan(+now)
      expect(c.dirty).toBe(0)
    }
  })
})
