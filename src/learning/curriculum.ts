import type { Store } from '../data/store'
import type { Kanji } from '../data/types'
import type { ItemId } from '../db/db'

export const kanjiId = (ch: string): ItemId => `k:${ch}`
export const radicalId = (ch: string): ItemId => `r:${ch}`
export const parseId = (id: ItemId) => ({ type: id[0] as 'k' | 'r', ch: id.slice(2) })

/**
 * Global learning order: the textbook order of the kanji list (data/order.json, N5 → N4),
 * and every component (radical or simpler kanji) placed right before the first kanji that needs it.
 * A component that is a kanji of a harder level than the kanji it builds (未 in 妹) is not pulled forward: it is
 * learned in its own place, so N5 stays pure N5 and N4 starts clean. Until then it is just a part of the picture.
 */
export function learningOrder(store: Store): ItemId[] {
  const order: ItemId[] = []
  const seen = new Set<string>()
  const sorted = store.kanji // already in textbook order

  const visitKanji = (k: Kanji) => {
    if (seen.has(k.ch)) return
    seen.add(k.ch)
    for (const p of k.parts) {
      const sub = store.kanjiBy.get(p.el)
      if (sub) {
        if (sub.jlpt >= k.jlpt) visitKanji(sub)
      } else if (store.radicalBy.has(p.el) && !seen.has(p.el)) {
        seen.add(p.el)
        order.push(radicalId(p.el))
      }
    }
    order.push(kanjiId(k.ch))
  }
  sorted.forEach(visitKanji)
  return order
}

/**
 * Where lessons start and end, counted in kanji of the learning order. Lessons sit on a fixed grid: every `size`
 * kanji, so everybody is on the same lesson whatever their history. N4 starts a grid of its own right after the last
 * N5 kanji, so a lesson never mixes the two levels.
 */
function lessonEnd(store: Store, order: ItemId[], first: number, size: number): number {
  const levels = order.filter((id) => id.startsWith('k:')).map((id) => store.kanjiBy.get(id.slice(2))!.jlpt)
  const n5End = levels.reduce((end, jlpt, i) => (jlpt === 5 ? i + 1 : end), 0)
  const [from, to] = first < n5End ? [0, n5End] : [n5End, levels.length]
  let end = from + (Math.floor((first - from) / size) + 1) * size
  // someone who is off the grid (older lessons counted radicals, or the size was changed) catches up with a shorter
  // lesson, or with a longer one when the short one would be too small to be worth a lesson
  if (end - first < Math.ceil(size / 2)) end += size
  return Math.min(end, to)
}

/**
 * Next items to study. The lesson holds the next kanji of the learning order up to the end of its grid cell
 * (`lessonEnd`; `size` kanji when the learner is on the grid), and the radicals that introduce them come on top
 * (each stands right before its kanji), so radicals never push kanji into the next lesson.
 */
export function nextLessonItems(store: Store, learned: Set<string>, size: number): ItemId[] {
  const order = learningOrder(store)
  const first = order.filter((id) => id.startsWith('k:')).findIndex((id) => !learned.has(id))
  if (first < 0) return order.filter((id) => !learned.has(id)) // only radicals can be left
  const end = lessonEnd(store, order, first, size)

  const out: ItemId[] = []
  // a radical waits for the kanji that follows it, and is dropped if that kanji is past the end of the lesson
  let pending: ItemId[] = []
  let index = 0
  for (const id of order) {
    if (!id.startsWith('k:')) {
      if (!learned.has(id)) pending.push(id)
      continue
    }
    if (index++ >= end) break
    if (learned.has(id)) continue
    out.push(...pending, id)
    pending = []
  }
  return out
}
export type StartLevel = 5 | 4

/**
 * Everything the learner is assumed to know when starting at `level`: every kanji of the lower levels (with N4
 * that is all N5 kanji), together with the radicals and simpler kanji they are built from.
 */
export function itemsBeforeLevel(store: Store, level: StartLevel): ItemId[] {
  const known = new Set<ItemId>()
  const add = (k: Kanji) => {
    if (known.has(kanjiId(k.ch))) return
    known.add(kanjiId(k.ch))
    // the parts of a known kanji were learned with it, except parts that are kanji of the level being started
    for (const p of k.parts) {
      const sub = store.kanjiBy.get(p.el)
      if (sub) {
        if (sub.jlpt > level) add(sub)
      } else if (store.radicalBy.has(p.el)) known.add(radicalId(p.el))
    }
  }
  store.kanji.filter((k) => k.jlpt > level).forEach(add)
  return learningOrder(store).filter((id) => known.has(id))
}

export function availableLessonCount(store: Store, learned: Set<string>) {
  return learningOrder(store).filter((id) => !learned.has(id)).length
}
