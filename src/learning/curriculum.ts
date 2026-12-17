import type { Store } from '../data/store'
import type { Kanji } from '../data/types'
import type { ItemId } from '../db/db'

export const kanjiId = (ch: string): ItemId => `k:${ch}`
export const radicalId = (ch: string): ItemId => `r:${ch}`
export const parseId = (id: ItemId) => ({ type: id[0] as 'k' | 'r', ch: id.slice(2) })

/**
 * Global learning order: N5 before N4, more frequent first, and every component
 * (radical or simpler kanji) placed right before the first kanji that needs it.
 */
export function learningOrder(store: Store): ItemId[] {
  const order: ItemId[] = []
  const seen = new Set<string>()
  const sorted = [...store.kanji].sort((a, b) => b.jlpt - a.jlpt || (a.freq ?? 9999) - (b.freq ?? 9999))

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

/** Next items to study: the first not-yet-learned entries of the global order. */
export function nextLessonItems(store: Store, learned: Set<string>, size: number): ItemId[] {
  const out: ItemId[] = []
  for (const id of learningOrder(store)) {
    if (learned.has(id)) continue
    out.push(id)
    // keep a radical together with the kanji that introduces it
    if (out.length >= size && id.startsWith('k:')) break
  }
  return out
}

export function availableLessonCount(store: Store, learned: Set<string>) {
  return learningOrder(store).filter((id) => !learned.has(id)).length
}
