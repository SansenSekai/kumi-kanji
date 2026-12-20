import { describe, expect, it } from 'vitest'
import { State } from 'ts-fsrs'
import type { Store } from '../data/store'
import type { Kanji, Radical } from '../data/types'
import { itemsBeforeLevel, learningOrder, nextLessonItems } from './curriculum'
import { assumedKnownCard } from './srs'

const kanji = (ch: string, jlpt: 5 | 4, parts: string[]): Kanji => ({ ch, jlpt, parts: parts.map((el) => ({ el })) }) as unknown as Kanji
const radical = (ch: string): Radical => ({ ch }) as unknown as Radical

// textbook order: N5 日 (needs radical 一), N5 木, N4 林 (木 + 木), N4 森 (needs 林 and radical 灬), N4 月
const store = (() => {
  const k = [kanji('日', 5, ['一']), kanji('木', 5, []), kanji('林', 4, ['木']), kanji('森', 4, ['林', '灬']), kanji('月', 4, [])]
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

  it('a kanji of a higher level used as a part of a known kanji is known too, wherever it sits in the book', () => {
    const k = [kanji('日', 5, ['一']), kanji('校', 5, ['木', '交']), kanji('木', 5, []), kanji('交', 4, []), kanji('森', 4, ['木'])]
    const r = [radical('一')]
    const s = { kanji: k, radicals: r, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicalBy: new Map(r.map((x) => [x.ch, x])) } as unknown as Store
    // 交 is an N4 kanji, but it was learned as a part of the N5 kanji 校; the real N4 lessons start after it
    expect(itemsBeforeLevel(s, 4)).toEqual(['r:一', 'k:日', 'k:木', 'k:交', 'k:校'])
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
describe('nextLessonItems', () => {
  // order: r:一 k:日 k:木 k:林 r:灬 k:森 k:月
  const ids = (learned: string[], size: number) => nextLessonItems(store, new Set(learned), size)

  it('the size counts kanji, radicals come on top', () => {
    expect(ids([], 1)).toEqual(['r:一', 'k:日'])
    expect(ids([], 2)).toEqual(['r:一', 'k:日', 'k:木'])
    expect(ids([], 4)).toEqual(['r:一', 'k:日', 'k:木', 'k:林', 'r:灬', 'k:森'])
  })

  it('a radical stays with the kanji that introduces it and is never left for the next lesson', () => {
    expect(ids(['r:一', 'k:日', 'k:木'], 1)).toEqual(['k:林'])
    expect(ids(['r:一', 'k:日', 'k:木'], 2)).toEqual(['k:林', 'r:灬', 'k:森'])
    expect(ids(['r:一', 'k:日', 'k:木', 'k:林', 'r:灬', 'k:森'], 3)).toEqual(['k:月'])
  })

  it('consecutive lessons cover the same kanji whatever radicals they carry', () => {
    const first = ids([], 3)
    const second = ids(first, 3)
    expect([...first, ...second].filter((i) => i.startsWith('k:'))).toEqual(['k:日', 'k:木', 'k:林', 'k:森', 'k:月'])
  })
})
