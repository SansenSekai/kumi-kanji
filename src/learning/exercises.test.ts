import { describe, expect, it } from 'vitest'
import type { Store } from '../data/store'
import type { Kanji, Word } from '../data/types'
import { assemblableKanji, buildExercise, canBuild, exerciseForItem, gapCandidates, pickLessonTasks, wordCandidates, type BuildContext } from './exercises'

const kanji = (ch: string): Kanji =>
  ({ ch, jlpt: 5, parts: [], paths: ['M0 0'], words: [], sentences: [], lookalikes: [], on: [], kun: [], meanings: [ch] }) as unknown as Kanji
const word = (id: string, text: string, jlpt: Word['jlpt'] = 5): Word =>
  ({ id, text, reading: 'x', segs: [{ t: text, r: 'x' }], meaning: `m-${text}`, meaningEn: '', jlpt, kanji: [] }) as unknown as Word

const chars = ['日', '本', '人', '休', '木', '月', '火']
const words = [word('1', '日本'), word('2', '休日'), word('3', '日々'), word('4', '人'), word('5', '日本人'), word('6', '会う'), word('7', '日日'), word('8', '外国人')]
const store = (() => {
  const k = chars.map(kanji)
  return { kanji: k, kanjiBy: new Map(k.map((x) => [x.ch, x])), words, radicals: [] } as unknown as Store
})()

const ctx = (known: string[], level = 0): BuildContext => ({ store, known: new Set(known), confusions: [], level })

describe('assemblableKanji', () => {
  it('takes words of 2–4 distinct kanji from the set', () => {
    expect(assemblableKanji(store, words[0])).toEqual(['日', '本'])
    expect(assemblableKanji(store, words[4])).toEqual(['日', '本', '人'])
  })

  it('rejects single kanji, repeated kanji, the iteration mark and kanji outside the set', () => {
    expect(assemblableKanji(store, words[3])).toBeNull() // 人
    expect(assemblableKanji(store, words[2])).toBeNull() // 日々
    expect(assemblableKanji(store, words[6])).toBeNull() // 日日
    expect(assemblableKanji(store, words[5])).toBeNull() // 会う: 会 is not in the set here
    expect(assemblableKanji(store, words[7])).toBeNull() // 外国人: 外, 国 are not in the set
  })
})

describe('word candidates only use kanji the learner knows', () => {
  const texts = (known: string[], ch: string) => wordCandidates({ store, known: new Set(known) }, store.kanjiBy.get(ch)!).map((c) => c.word.text)

  it('nothing is offered until the other kanji are known', () => {
    expect(texts([], '日')).toEqual([])
    expect(texts(['日'], '日')).toEqual([])
  })

  it('the practised kanji itself does not need to be known (a lesson, a kanji page)', () => {
    expect(texts(['本'], '日')).toEqual(['日本'])
  })

  it('words outside the course lists (rare words, names) are never offered', () => {
    const s = { ...store, words: [word('u1', '日本', null), word('u2', '休日')] } as unknown as Store
    expect(wordCandidates({ store: s, known: new Set(['本', '日']) }, store.kanjiBy.get('日')!).map((c) => c.word.id)).toEqual([])
    expect(wordCandidates({ store: s, known: new Set(['日']) }, store.kanjiBy.get('休')!).map((c) => c.word.id)).toEqual(['u2'])
  })

  it('a word needs all of its kanji', () => {
    expect(texts(['本'], '日')).not.toContain('日本人')
    expect(texts(['本', '人'], '日').sort()).toEqual(['日本', '日本人'])
    expect(texts(['日'], '休')).toEqual(['休日'])
  })

  it('canBuild follows the same rule and is false without a context', () => {
    const k = store.kanjiBy.get('休')!
    expect(canBuild('word', k)).toBe(false)
    expect(canBuild('word', k, { store, known: new Set() })).toBe(false)
    expect(canBuild('word', k, { store, known: new Set(['日']) })).toBe(true)
  })
})

describe('buildExercise word', () => {
  it('builds slots in word order and tiles from known kanji only', () => {
    const known = ['日', '本', '人', '木', '月']
    for (let i = 0; i < 40; i++) {
      const ex = buildExercise(ctx(known, i % 4), 'word', store.kanjiBy.get('日')!)
      if (ex.kind !== 'word') throw new Error('expected a word exercise')
      expect(ex.answer.join('')).toBe(ex.word.text.replace(/[^\u4e00-\u9fff]/g, ''))
      expect(ex.tiles).toEqual(expect.arrayContaining(ex.answer))
      expect(new Set(ex.tiles).size).toBe(ex.tiles.length)
      for (const t of ex.tiles) expect(known).toContain(t)
      expect(ex.tiles).not.toContain('休')
      expect(ex.tiles).not.toContain('火')
    }
  })

  it('falls back to another trainer when no word fits', () => {
    const ex = buildExercise(ctx([]), 'word', store.kanjiBy.get('火')!)
    expect(ex.kind).toBe('stroke')
  })
})

describe('pickLessonTasks', () => {
  const pick = (known: string[], chars: string[], max = 3) =>
    pickLessonTasks({ store, known: new Set(known) }, chars.map((c) => store.kanjiBy.get(c)!), max)

  it('does not ask the same word for two kanji of one lesson', () => {
    // 日本 is the only word for both 日 and 本 here
    expect(pick(['日', '本'], ['日', '本']).length).toBe(1)
  })

  it('every task gets a different word', () => {
    for (let i = 0; i < 30; i++) {
      const picked = pick(['日', '本', '人', '休'], ['日', '本', '人', '休'])
      expect(new Set(picked.map((p) => p.wordId)).size).toBe(picked.length)
    }
  })

  it('respects the limit and skips kanji with no context', () => {
    expect(pick(['日', '本', '人', '休'], ['日', '本', '人', '休'], 1).length).toBe(1)
    expect(pick([], ['火'])).toEqual([])
  })

  it('buildExercise uses the chosen word', () => {
    for (let i = 0; i < 20; i++) {
      const ex = buildExercise({ ...ctx(['日', '本', '人']), wordId: '5' }, 'word', store.kanjiBy.get('日')!)
      if (ex.kind !== 'word') throw new Error('expected a word exercise')
      expect(ex.word.id).toBe('5')
    }
  })
})

describe('gap contexts for early lessons', () => {
  // 月 has no word to assemble, only a sentence and kana-mixed words; 田 only appears in a sentence with an unknown kanji
  const gw = [word('g1', '月'), word('g2', 'お月'), word('g3', '月火'), word('g4', '田月')]
  const gs = [{ id: 1, jp: '月がきれいよ。', ru: 'Луна прекрасна.', kanji: ['月'] }, { id: 2, jp: '田で月を見る', ru: '…', kanji: ['田', '月'] }, { id: 3, jp: '月と木', ru: '…', kanji: ['月', '木'] }]
  const withGaps = (() => {
    const t = kanji('月')
    t.words = gw.map((w) => w.id)
    t.sentences = gs.map((s) => s.id)
    const k = [t, kanji('火'), kanji('田'), kanji('木')]
    return {
      kanji: k, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicals: [],
      words: gw, wordBy: new Map(gw.map((w) => [w.id, w])),
      sentenceBy: new Map(gs.map((s) => [s.id, s])),
    } as unknown as Store
  })()
  const k = withGaps.kanjiBy.get('月')!

  it('only contexts the learner can read, never the bare kanji', () => {
    const c = gapCandidates({ store: withGaps, known: new Set(['月']) }, k)
    expect(c.words.map((w) => w.text)).toEqual(['お月'])
    expect(c.sentences.map((s) => s.id)).toEqual([1])
  })

  it('knowing more kanji opens more contexts', () => {
    const c = gapCandidates({ store: withGaps, known: new Set(['月', '火', '木']) }, k)
    expect(c.words.map((w) => w.text).sort()).toEqual(['お月', '月火'])
    expect(c.sentences.map((s) => s.id)).toEqual([1, 3])
  })

  it('a lesson falls back to a gap task and never repeats a context', () => {
    for (let i = 0; i < 30; i++) {
      const tasks = pickLessonTasks({ store: withGaps, known: new Set(['月']) }, [k, withGaps.kanjiBy.get('火')!], 3)
      expect(tasks[0]).toMatchObject({ ch: '月', kind: 'gap' })
      const keys = tasks.map((t) => t.sentenceId ?? t.wordId)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })

  it('buildExercise blanks the chosen sentence', () => {
    const ex = buildExercise({ store: withGaps, known: new Set(['月']), confusions: [], level: 0, sentenceId: 1 }, 'gap', k)
    if (ex.kind !== 'gap') throw new Error('expected a gap exercise')
    expect(ex.sentence?.id).toBe(1)
    expect(ex.before + ex.after).toBe('がきれいよ。')
  })
})

describe('exerciseForItem for radicals', () => {
  const rad = { ch: 'ノ', usedIn: ['九', '千'] }
  const parts = (...els: string[]) => els.map((el, i) => ({ el, strokes: [i] }))
  const s = (() => {
    const a = { ...kanji('九'), parts: parts('ノ', '乙'), paths: ['M0 0', 'M1 1'] }
    const b = { ...kanji('千'), parts: parts('ノ', '十'), paths: ['M0 0', 'M1 1', 'M2 2'] }
    const k = [a, b]
    return { kanji: k, kanjiBy: new Map(k.map((x) => [x.ch, x])), radicalBy: new Map([[rad.ch, rad]]), words: [], radicals: [rad] } as unknown as Store
  })()
  const c = (known: string[]): BuildContext => ({ store: s, known: new Set(known), confusions: [], level: 0 })

  it('in a lesson a radical is drawn, never assembled (the kanji is assembled on its own)', () => {
    for (let i = 0; i < 60; i++) {
      const { exercise } = exerciseForItem(c(['九']), 'r:ノ', { lesson: true })
      expect(exercise.kind).toBe('stroke')
    }
  })

  it('does not assemble right after an assemble, and moves to another kanji when it can', () => {
    for (let i = 0; i < 60; i++) {
      const { exercise } = exerciseForItem(c(['九', '千']), 'r:ノ', { avoid: 'assemble' })
      expect(exercise.kind).toBe('stroke')
    }
    for (let i = 0; i < 20; i++) expect(exerciseForItem(c(['九', '千']), 'r:ノ', { avoidHost: '九' }).kanji.ch).toBe('千')
    expect(exerciseForItem(c(['九']), 'r:ノ', { avoidHost: '九' }).kanji.ch).toBe('九') // nothing else to show
  })
})
