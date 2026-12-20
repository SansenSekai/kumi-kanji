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

  it('a harder kanji used as a part of an easier one stays where the book puts it, in the order and in the assumed-known set', () => {
    // 交 is an N4 kanji and a part of the N5 kanji 校: it is not taught as a kanji during N5, and N4 starts with it
    const k = [kanji('日', 5, ['一']), kanji('校', 5, ['木', '交']), kanji('木', 5, []), kanji('交', 4, []), kanji('森', 4, ['木'])]
    const r = [radical('一')]
    const s = { kanji: k, radicals: r, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicalBy: new Map(r.map((x) => [x.ch, x])) } as unknown as Store
    expect(learningOrder(s)).toEqual(['r:一', 'k:日', 'k:木', 'k:校', 'k:交', 'k:森'])
    expect(itemsBeforeLevel(s, 4)).toEqual(['r:一', 'k:日', 'k:木', 'k:校'])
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
  // 12 kanji of N5 then 8 of N4; the radical 亠 introduces 丙 and 卯
  const n5 = [...'甲乙丙丁戊己庚辛壬癸子丑']
  const n4 = [...'寅卯辰巳午未申酉']
  const grid = (() => {
    const k = [...n5.map((c) => kanji(c, 5, c === '丙' ? ['亠'] : [])), ...n4.map((c) => kanji(c, 4, c === '卯' ? ['亠'] : []))]
    const r = [radical('亠')]
    return { kanji: k, radicals: r, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicalBy: new Map(r.map((x) => [x.ch, x])) } as unknown as Store
  })()
  const next = (learnedKanji: number, size: number) => {
    const order = learningOrder(grid)
    // everything up to and including the kanji number learnedKanji, radicals that stand before them too
    let seen = 0
    const learned = new Set<string>()
    for (const id of order) {
      if (id.startsWith('k:') && seen++ >= learnedKanji) break
      learned.add(id)
    }
    return nextLessonItems(grid, learned, size)
  }
  const kanjiOf = (items: string[]) => items.filter((i) => i.startsWith('k:')).map((i) => i.slice(2))

  it('size counts kanji, the radicals come on top', () => {
    expect(next(0, 5)).toEqual(['k:甲', 'k:乙', 'r:亠', 'k:丙', 'k:丁', 'k:戊'])
    expect(next(5, 5)).toEqual(['k:己', 'k:庚', 'k:辛', 'k:壬', 'k:癸'])
  })

  it('a lesson never mixes N5 and N4, and N4 starts a new lesson of its own', () => {
    expect(kanjiOf(next(10, 5))).toEqual(['子', '丑'])
    expect(kanjiOf(next(12, 5))).toEqual([...'寅卯辰巳午'])
    expect(kanjiOf(next(17, 5))).toEqual([...'未申酉'])
  })

  it('someone off the grid catches up: a shorter lesson, or a longer one when the short one would be tiny', () => {
    expect(kanjiOf(next(7, 5))).toEqual([...'辛壬癸'])
    expect(kanjiOf(next(8, 5))).toEqual([...'壬癸子丑'])
    expect(kanjiOf(next(9, 5))).toEqual([...'癸子丑'])
    expect(kanjiOf(next(1, 5))).toEqual([...'乙丙丁戊'])
  })

  it('lessons of any size cover every kanji once, in order, never mixing levels', () => {
    for (const size of [3, 4, 5, 6, 8, 10]) {
      let got = 0
      const all: string[] = []
      while (got < 20) {
        const lesson = kanjiOf(next(got, size))
        expect(lesson.length).toBeGreaterThan(0)
        expect(new Set(lesson.map((c) => grid.kanjiBy.get(c)!.jlpt)).size).toBe(1)
        all.push(...lesson)
        got += lesson.length
      }
      expect(all.join('')).toBe([...n5, ...n4].join(''))
    }
  })

  it('nothing is offered when everything is learned', () => {
    expect(next(20, 5)).toEqual([])
  })
})
