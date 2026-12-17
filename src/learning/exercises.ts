import type { Store } from '../data/store'
import type { Kanji, Sentence, Word } from '../data/types'
import type { ItemId } from '../db/db'
import { parseId } from './curriculum'

export type TrainerKind = 'gap' | 'stroke' | 'assemble' | 'lookalike'

export const TRAINERS: { kind: TrainerKind; title: string; description: string }[] = [
  { kind: 'gap', title: 'Пропуск в слове', description: 'Подставьте нужный кандзи в слово или фразу' },
  { kind: 'stroke', title: 'Дорисуй черты', description: 'Допишите недостающие черты или целый радикал' },
  { kind: 'assemble', title: 'Собери кандзи', description: 'Соберите кандзи из радикалов по значению' },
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

export type Exercise = GapExercise | StrokeExercise | AssembleExercise | LookAlikeExercise

export interface BuildContext {
  store: Store
  /** learned kanji chars, preferred as distractors */
  known: Set<string>
  /** kanji the user previously picked instead of the target */
  confusions: string[]
  /** 0 for new items, grows with FSRS stability; makes exercises harder */
  level: number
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

export function canBuild(kind: TrainerKind, k: Kanji): boolean {
  switch (kind) {
    case 'gap': return k.words.length > 0 || k.sentences.length > 0
    case 'stroke': return k.paths.length > 0
    case 'assemble': return k.parts.length >= 2
    case 'lookalike': return true
  }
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
  const words = k.words.map((id) => store.wordBy.get(id)!).filter(Boolean)
  const sentences = k.sentences.map((id) => store.sentenceBy.get(id)!).filter(Boolean)
  const useSentence = sentences.length > 0 && (words.length === 0 || (ctx.level > 0 && Math.random() < 0.4))

  if (useSentence) {
    const s = rnd(sentences)
    const i = s.jp.indexOf(k.ch)
    const opts = distractors(ctx, k, undefined, 5, new Set())
    return {
      kind: 'gap', target: k.ch, sentence: s,
      before: s.jp.slice(0, i), after: s.jp.slice(i + 1),
      translation: s.ru,
      options: shuffle([k.ch, ...opts]),
    }
  }
  const w = rnd(words)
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

export function buildExercise(ctx: BuildContext, kind: TrainerKind, k: Kanji, forcePart?: string): Exercise {
  switch (kind) {
    case 'gap': return buildGap(ctx, k)
    case 'stroke': return buildStroke(ctx, k, forcePart)
    case 'assemble': return buildAssemble(ctx, k)
    case 'lookalike': return buildLookAlike(ctx, k)
  }
}

/**
 * Picks an exercise for a review item. Kanji get any trainer; radicals are reviewed inside a
 * kanji that contains them (draw the missing radical or assemble the kanji).
 */
export function exerciseForItem(ctx: BuildContext, id: ItemId, avoid?: TrainerKind): { exercise: Exercise; kanji: Kanji } {
  const { store } = ctx
  const { type, ch } = parseId(id)
  if (type === 'k') {
    const k = store.kanjiBy.get(ch)!
    let kinds = TRAINERS.map((t) => t.kind).filter((t) => canBuild(t, k) && t !== avoid)
    if (ctx.confusions.length) kinds = [...kinds, 'lookalike']
    const kind = rnd(kinds.length ? kinds : (['stroke'] as TrainerKind[]))
    return { exercise: buildExercise(ctx, kind, k), kanji: k }
  }
  const r = store.radicalBy.get(ch)!
  const hosts = r.usedIn.map((c) => store.kanjiBy.get(c)!).filter(Boolean)
  const preferred = hosts.filter((h) => ctx.known.has(h.ch))
  const host = rnd(preferred.length ? preferred : hosts)
  const asAssemble = host.parts.length >= 2 && ctx.known.has(host.ch) && Math.random() < 0.3
  return {
    exercise: asAssemble ? buildAssemble(ctx, host) : buildStroke(ctx, host, ch),
    kanji: host,
  }
}
