import type { Store } from '../data/store'
import type { Kanji } from '../data/types'
import type { ItemId } from '../db/db'

export const kanjiId = (ch: string): ItemId => `k:${ch}`
export const radicalId = (ch: string): ItemId => `r:${ch}`
export const parseId = (id: ItemId) => ({ type: id[0] as 'k' | 'r', ch: id.slice(2) })

/**
 * Global learning order: the textbook order of the kanji list (data/order.json, N5 → N4),
 * and every component (radical or simpler kanji) placed right before the first kanji that needs it.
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
      if (sub) visitKanji(sub)
      else if (store.radicalBy.has(p.el) && !seen.has(p.el)) {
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
 * Next items to study: the first not-yet-learned entries of the global order. `size` counts kanji only; the radicals
 * that come with them are extra (they stand right before the kanji that introduces them), so a lesson of 5 always
 * covers 5 kanji of the book and radicals never push kanji into the next lesson.
 */
export function nextLessonItems(store: Store, learned: Set<string>, size: number): ItemId[] {
  const out: ItemId[] = []
  let kanji = 0
  for (const id of learningOrder(store)) {
    if (learned.has(id)) continue
    out.push(id)
    if (id.startsWith('k:') && ++kanji >= size) break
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
    // the parts of a known kanji were learned with it, even when a part is a kanji of a higher level
    for (const p of k.parts) {
      const sub = store.kanjiBy.get(p.el)
      if (sub) add(sub)
      else if (store.radicalBy.has(p.el)) known.add(radicalId(p.el))
    }
  }
  store.kanji.filter((k) => k.jlpt > level).forEach(add)
  return learningOrder(store).filter((id) => known.has(id))
}

export function availableLessonCount(store: Store, learned: Set<string>) {
  return learningOrder(store).filter((id) => !learned.has(id)).length
}
