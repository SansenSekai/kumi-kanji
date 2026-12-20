import type { Store } from '../data/store'
import type { Kanji, Sentence, Word } from '../data/types'
import type { ItemId } from '../db/db'
import { parseId } from './curriculum'

export type TrainerKind = 'gap' | 'stroke' | 'assemble' | 'word' | 'lookalike'

export const TRAINERS: { kind: TrainerKind; title: string; description: string }[] = [
  { kind: 'gap', title: 'Пропуск в слове', description: 'Подставьте нужный кандзи в слово или фразу' },
  { kind: 'stroke', title: 'Дорисуй черты', description: 'Допишите недостающие черты или целый радикал' },
  { kind: 'assemble', title: 'Собери кандзи', description: 'Соберите кандзи из радикалов по значению' },
  { kind: 'word', title: 'Собери слово', description: 'Составьте слово из уже знакомых кандзи по значению' },
  { kind: 'lookalike', title: 'Похожие кандзи', description: 'Отличите кандзи от похожих на него' },
]

export interface GapExercise {
  kind: 'gap'
  target: string
  /** word or sentence split around the blank */
  before: string
  after: string
  word?: Word
  sentence?: Sentence
  /** reading of the blanked kanji in this context, if known */
  reading?: string
  translation: string
  options: string[]
}

export interface StrokeExercise {
  kind: 'stroke'
  target: string
  hidden: number[]
  /** set when a whole component is hidden */
  part?: string
}

export interface AssembleExercise {
  kind: 'assemble'
  target: string
  answer: string[]
  tiles: string[]
}

export interface LookAlikeExercise {
  kind: 'lookalike'
  target: string
  word?: Word
  options: string[]
}

export interface WordExercise {
  kind: 'word'
  target: string
  word: Word
  /** the kanji of the word, in order: one slot each */
  answer: string[]
  tiles: string[]
  /** show the meaning under each tile (easier) */
  labels: boolean
}

export type Exercise = GapExercise | StrokeExercise | AssembleExercise | WordExercise | LookAlikeExercise

export interface BuildContext {
  store: Store
  /** learned kanji chars, preferred as distractors */
  known: Set<string>
  /** kanji the user previously picked instead of the target */
  confusions: string[]
  /** 0 for new items, grows with FSRS stability; makes exercises harder */
  level: number
  /** a specific word for the `word` and `gap` trainers (the lesson picks distinct contexts up front) */
  wordId?: string
  /** a specific sentence for the `gap` trainer */
  sentenceId?: number
}

const rnd = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)]
export const shuffle = <T,>(a: T[]): T[] => {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[b[i], b[j]] = [b[j], b[i]]
  }
  return b
}
const uniq = <T,>(a: T[]) => [...new Set(a)]
const kata2hira = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const readingSet = (k: Kanji) => new Set([...k.on.map(kata2hira), ...k.kun.map((r) => r.replace(/^-|-$/g, '').split('.')[0])])

/** What `canBuild` needs to know about the learner. */
export type KnownContext = Pick<BuildContext, 'store' | 'known'>

export function canBuild(kind: TrainerKind, k: Kanji, ctx?: KnownContext): boolean {
  switch (kind) {
    case 'gap': return k.words.length > 0 || k.sentences.length > 0
    case 'stroke': return k.paths.length > 0
    case 'assemble': return k.parts.length >= 2
    case 'word': return !!ctx && wordCandidates(ctx, k).length > 0
    case 'lookalike': return true
  }
}

const IDEOGRAPH = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々]/

/**
 * The kanji of a word in order, if the word can be assembled from tiles: 2–4 kanji, all from our set, none
 * repeated (so each tile is used once). Words with 々 or a kanji outside the set are not suitable.
 */
export function assemblableKanji(store: Pick<Store, 'kanjiBy'>, w: Word): string[] | null {
  const out: string[] = []
  for (const c of w.text) {
    if (!IDEOGRAPH.test(c)) continue
    if (!store.kanjiBy.has(c)) return null
    out.push(c)
  }
  return out.length >= 2 && out.length <= 4 && new Set(out).size === out.length ? out : null
}

interface WordCandidate {
  word: Word
  answer: string[]
}

const wordIndexCache = new WeakMap<object, Map<string, WordCandidate[]>>()

/** Assemblable words by each kanji they contain. */
function wordIndex(store: Store): Map<string, WordCandidate[]> {
  let index = wordIndexCache.get(store)
  if (!index) {
    index = new Map()
    for (const word of store.words) {
      // only words from the course lists (N5/N4 and the book's former N3): the rest are rare words and names that
      // a dictionary added for coverage (千鳥, 関東), and their translations are often odd
      if (word.jlpt == null) continue
      const answer = assemblableKanji(store, word)
      if (!answer) continue
      for (const c of answer) index.set(c, [...(index.get(c) ?? []), { word, answer }])
    }
    wordIndexCache.set(store, index)
  }
  return index
}

/**
 * Words containing `k` whose other kanji the learner presumably already knows. The kanji being practised is
 * always allowed, even when it has no card yet (a lesson, or a kanji page opened ahead of the lessons).
 */
export function wordCandidates(ctx: KnownContext, k: Kanji): WordCandidate[] {
  return (wordIndex(ctx.store).get(k.ch) ?? []).filter((c) => c.answer.every((x) => x === k.ch || ctx.known.has(x)))
}

/** Distractor kanji ordered from most to least confusing. */
function distractors(ctx: BuildContext, k: Kanji, reading: string | undefined, count: number, exclude: Set<string>): string[] {
  const { store, known } = ctx
  const ok = (c: string) => c !== k.ch && !exclude.has(c) && store.kanjiBy.has(c)
  const comps = new Set(k.parts.map((p) => p.el))
  const sameReading = reading
    ? store.kanji.filter((o) => readingSet(o).has(kata2hira(reading).replace(/[っ]$/, ''))).map((o) => o.ch)
    : []
  const sharedPart = store.kanji.filter((o) => o.parts.some((p) => comps.has(p.el))).map((o) => o.ch)
  const tiers = [ctx.confusions, k.lookalikes, shuffle(sameReading), shuffle(sharedPart)]
  const out: string[] = []
  for (const tier of tiers) {
    const t = tier.filter(ok)
    // learned kanji first: confusing a kanji with one you have never seen teaches little
    for (const c of [...t.filter((c) => known.has(c)), ...t.filter((c) => !known.has(c))]) {
      if (out.length >= count) return out
      if (!out.includes(c)) out.push(c)
    }
  }
  const pool = shuffle(store.kanji.map((o) => o.ch).filter((c) => ok(c) && !out.includes(c)))
  pool.sort((a, b) => Number(known.has(b)) - Number(known.has(a)))
  return [...out, ...pool].slice(0, count)
}

function buildGap(ctx: BuildContext, k: Kanji): GapExercise {
  const { store } = ctx
  const everything = {
    words: k.words.map((id) => store.wordBy.get(id)!).filter(Boolean),
    sentences: k.sentences.map((id) => store.sentenceBy.get(id)!).filter(Boolean),
  }
  // contexts made of known kanji first; with none, any context rather than no exercise
  const fit = gapCandidates(ctx, k)
  const { words, sentences } = fit.words.length || fit.sentences.length ? fit : everything
  const chosenSentence = ctx.sentenceId != null ? everything.sentences.find((s) => s.id === ctx.sentenceId) : undefined
  const chosenWord = ctx.wordId ? everything.words.find((w) => w.id === ctx.wordId) : undefined
  const useSentence =
    !!chosenSentence || (!chosenWord && sentences.length > 0 && (words.length === 0 || (ctx.level > 0 && Math.random() < 0.4)))

  if (useSentence) {
    const s = chosenSentence ?? rnd(sentences)
    const i = s.jp.indexOf(k.ch)
    const opts = distractors(ctx, k, undefined, 5, new Set())
    return {
      kind: 'gap', target: k.ch, sentence: s,
      before: s.jp.slice(0, i), after: s.jp.slice(i + 1),
      translation: s.ru,
      options: shuffle([k.ch, ...opts]),
    }
  }
  const w = chosenWord ?? rnd(words)
  const seg = w.segs.find((s) => s.r && s.t.includes(k.ch))
  const reading = seg && seg.t === k.ch ? seg.r : undefined
  const i = w.text.indexOf(k.ch)
  // a distractor that spells another real word with the same reading would be a correct answer too
  const ambiguous = new Set(
    store.kanji
      .map((o) => o.ch)
      .filter((c) => store.words.some((x) => x.reading === w.reading && x.text === w.text.slice(0, i) + c + w.text.slice(i + 1))),
  )
  const opts = distractors(ctx, k, reading, ctx.level > 2 ? 5 : 3, ambiguous)
  return {
    kind: 'gap', target: k.ch, word: w,
    before: w.text.slice(0, i), after: w.text.slice(i + 1),
    reading,
    translation: w.meaning,
    options: shuffle([k.ch, ...opts]),
  }
}

function buildStroke(ctx: BuildContext, k: Kanji, forcePart?: string): StrokeExercise {
  const n = k.paths.length
  const part = forcePart ? k.parts.find((p) => p.el === forcePart) : undefined
  if (part) return { kind: 'stroke', target: k.ch, hidden: part.strokes, part: part.el }

  const roll = Math.random()
  const partsOk = k.parts.filter((p) => p.strokes.length < n)
  if (ctx.level >= 2 && partsOk.length && roll < 0.5) {
    const p = rnd(partsOk)
    return { kind: 'stroke', target: k.ch, hidden: p.strokes, part: p.el }
  }
  if (ctx.level >= 1 && n >= 4 && roll < 0.8) {
    const len = Math.min(n - 1, 2 + Math.floor(Math.random() * 2))
    const start = Math.floor(Math.random() * (n - len + 1))
    return { kind: 'stroke', target: k.ch, hidden: Array.from({ length: len }, (_, i) => start + i) }
  }
  return { kind: 'stroke', target: k.ch, hidden: [Math.floor(Math.random() * n)] }
}

function buildAssemble(ctx: BuildContext, k: Kanji): AssembleExercise {
  const { store } = ctx
  const answer = uniq(k.parts.map((p) => p.el))
  const fromLookalikes = k.lookalikes.flatMap((c) => store.kanjiBy.get(c)?.parts.map((p) => p.el) ?? [])
  const known = [...ctx.known].flatMap((c) => store.kanjiBy.get(c)?.parts.map((p) => p.el) ?? [])
  const random = shuffle(store.radicals.map((r) => r.ch))
  const extra: string[] = []
  const want = Math.max(3, 7 - answer.length)
  for (const c of [...shuffle(fromLookalikes), ...shuffle(known), ...random]) {
    if (extra.length >= want) break
    if (!answer.includes(c) && !extra.includes(c) && c !== k.ch) extra.push(c)
  }
  return { kind: 'assemble', target: k.ch, answer, tiles: shuffle([...answer, ...extra]) }
}

function buildLookAlike(ctx: BuildContext, k: Kanji): LookAlikeExercise {
  const { store } = ctx
  const opts = uniq([...ctx.confusions, ...k.lookalikes].filter((c) => store.kanjiBy.has(c) && c !== k.ch)).slice(0, 5)
  const more = opts.length < 3 ? distractors(ctx, k, undefined, 3 - opts.length, new Set(opts)) : []
  const words = k.words.map((id) => store.wordBy.get(id)!).filter(Boolean)
  return {
    kind: 'lookalike', target: k.ch,
    word: words.length && Math.random() < 0.5 ? rnd(words) : undefined,
    options: shuffle([k.ch, ...opts, ...more]),
  }
}

/** Tiles for a word: its kanji plus kanji the learner already knows, the most confusable first. */
function wordTiles(ctx: BuildContext, answer: string[]): string[] {
  const { store, known } = ctx
  const ok = (c: string) => !answer.includes(c) && known.has(c) && store.kanjiBy.has(c)
  const comps = new Set(answer.flatMap((c) => store.kanjiBy.get(c)!.parts.map((p) => p.el)))
  const index = wordIndex(store)
  const tiers = [
    ctx.confusions,
    answer.flatMap((c) => store.kanjiBy.get(c)!.lookalikes),
    // kanji that appear in other words with the same kanji
    shuffle(answer.flatMap((c) => (index.get(c) ?? []).flatMap((x) => x.answer))),
    shuffle(store.kanji.filter((o) => o.parts.some((p) => comps.has(p.el))).map((o) => o.ch)),
    shuffle([...known]),
  ]
  const want = Math.max(3, (ctx.level >= 2 ? 8 : 6) - answer.length)
  const extra: string[] = []
  for (const tier of tiers) {
    for (const c of tier) {
      if (extra.length >= want) break
      if (ok(c) && !extra.includes(c)) extra.push(c)
    }
  }
  return shuffle([...answer, ...extra])
}

/** Prefer words from the JLPT lists: they are more useful than rare ones. */
const preferCommon = (candidates: WordCandidate[]) => {
  const common = candidates.filter((c) => c.word.jlpt != null)
  return common.length ? common : candidates
}

/** True if every kanji of `text` other than `k` itself is known (so the learner can read the whole context). */
function readable(ctx: KnownContext, k: Kanji, text: string): boolean {
  for (const c of text) if (IDEOGRAPH.test(c) && c !== k.ch && c !== '々' && !ctx.known.has(c)) return false
  return true
}

/**
 * Contexts for a "gap" task made only of kanji the learner knows: words (not the bare kanji, that would be a blank
 * with nothing around it) and sentences.
 */
export function gapCandidates(ctx: KnownContext, k: Kanji): { words: Word[]; sentences: Sentence[] } {
  const { store } = ctx
  return {
    words: k.words.map((id) => store.wordBy.get(id)!).filter((w) => w && w.jlpt != null && w.text !== k.ch && readable(ctx, k, w.text)),
    sentences: k.sentences.map((id) => store.sentenceBy.get(id)!).filter((s) => s && readable(ctx, k, s.jp)),
  }
}

export interface LessonTask {
  ch: string
  kind: 'word' | 'gap'
  /** the word to assemble, or to blank in a `gap` task */
  wordId?: string
  /** the sentence to blank in a `gap` task */
  sentenceId?: number
}

/**
 * Picks at most `max` context tasks for the end of a lesson, each with a different word or sentence, built only
 * from kanji the learner knows. For each kanji, in order: a word to assemble (「山川」), else a sentence or a word
 * with the kanji blanked out (「月がきれいよ」, 「お金」). One word often fits several kanji, and asking it twice
 * teaches nothing, so a kanji whose contexts are all taken gets no task. Early lessons have little to choose
 * from, so this may well return fewer than `max`, or nothing.
 */
export function pickLessonTasks(ctx: KnownContext, kanji: Kanji[], max: number): LessonTask[] {
  const used = new Set<string>()
  const out: LessonTask[] = []
  for (const k of kanji) {
    if (out.length >= max) break
    const free = wordCandidates(ctx, k).filter((c) => !used.has(`w${c.word.id}`))
    if (free.length) {
      const { word } = rnd(preferCommon(free))
      used.add(`w${word.id}`)
      out.push({ ch: k.ch, kind: 'word', wordId: word.id })
      continue
    }
    const gap = gapCandidates(ctx, k)
    const sentences = gap.sentences.filter((s) => !used.has(`s${s.id}`))
    const words = gap.words.filter((w) => !used.has(`w${w.id}`))
    if (sentences.length) {
      const s = rnd(sentences)
      used.add(`s${s.id}`)
      out.push({ ch: k.ch, kind: 'gap', sentenceId: s.id })
    } else if (words.length) {
      const w = rnd(words)
      used.add(`w${w.id}`)
      out.push({ ch: k.ch, kind: 'gap', wordId: w.id })
    }
  }
  return out
}

function buildWord(ctx: BuildContext, k: Kanji): WordExercise | null {
  const candidates = wordCandidates(ctx, k)
  if (!candidates.length) return null
  const { word, answer } = (ctx.wordId && candidates.find((c) => c.word.id === ctx.wordId)) || rnd(preferCommon(candidates))
  return { kind: 'word', target: k.ch, word, answer, tiles: wordTiles(ctx, answer), labels: ctx.level < 2 }
}

export function buildExercise(ctx: BuildContext, kind: TrainerKind, k: Kanji, forcePart?: string): Exercise {
  switch (kind) {
    case 'gap': return buildGap(ctx, k)
    case 'stroke': return buildStroke(ctx, k, forcePart)
    case 'assemble': return buildAssemble(ctx, k)
    // no suitable word (for example the other kanji are not learned yet): fall back to what always works
    case 'word': return buildWord(ctx, k) ?? (k.parts.length >= 2 ? buildAssemble(ctx, k) : buildStroke(ctx, k))
    case 'lookalike': return buildLookAlike(ctx, k)
  }
}

/**
 * Picks an exercise for a review item. Kanji get any trainer; radicals are reviewed inside a
 * kanji that contains them (draw the missing radical or assemble the kanji).
 */
export interface ItemOptions {
  /** the trainer of the previous exercise: not repeated back to back */
  avoid?: TrainerKind
  /** the kanji the previous exercise was about: a radical is shown in another kanji when possible */
  avoidHost?: string
  /** a lesson: the kanji themselves are assembled elsewhere in the check, so a radical is only ever drawn */
  lesson?: boolean
}

export function exerciseForItem(ctx: BuildContext, id: ItemId, opts: ItemOptions = {}): { exercise: Exercise; kanji: Kanji } {
  const { store } = ctx
  const { avoid, avoidHost, lesson } = opts
  const { type, ch } = parseId(id)
  if (type === 'k') {
    const k = store.kanjiBy.get(ch)!
    let kinds = TRAINERS.map((t) => t.kind).filter((t) => canBuild(t, k, ctx) && t !== avoid)
    if (ctx.confusions.length) kinds = [...kinds, 'lookalike']
    const kind = rnd(kinds.length ? kinds : (['stroke'] as TrainerKind[]))
    return { exercise: buildExercise(ctx, kind, k), kanji: k }
  }
  const r = store.radicalBy.get(ch)!
  const hosts = r.usedIn.map((c) => store.kanjiBy.get(c)!).filter(Boolean)
  const preferred = hosts.filter((h) => ctx.known.has(h.ch))
  const pool = preferred.length ? preferred : hosts
  const host = rnd(pool.filter((h) => h.ch !== avoidHost).length ? pool.filter((h) => h.ch !== avoidHost) : pool)
  // "assemble the kanji" would repeat the check of the kanji itself when radical and kanji come one after another
  const asAssemble = !lesson && avoid !== 'assemble' && host.parts.length >= 2 && ctx.known.has(host.ch) && Math.random() < 0.3
  return {
    exercise: asAssemble ? buildAssemble(ctx, host) : buildStroke(ctx, host, ch),
    kanji: host,
  }
}
