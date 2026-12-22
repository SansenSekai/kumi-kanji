import { createContext, useContext } from 'react'
import type { Dataset, Kanji, Radical, Sentence, Word } from './types'

export interface Store extends Dataset {
  kanjiBy: Map<string, Kanji>
  radicalBy: Map<string, Radical>
  wordBy: Map<string, Word>
  sentenceBy: Map<number, Sentence>
}

export async function loadStore(): Promise<Store> {
  const get = async <T,>(name: string): Promise<T> => {
    const res = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`)
    if (!res.ok) throw new Error(`Не удалось загрузить ${name}.json`)
    return res.json()
  }
  const [kanji, radicals, words, sentences] = await Promise.all([
    get<Kanji[]>('kanji'),
    get<Radical[]>('radicals'),
    get<Word[]>('words'),
    get<Sentence[]>('sentences'),
  ])
  return {
    kanji, radicals, words, sentences,
    kanjiBy: new Map(kanji.map((k) => [k.ch, k])),
    radicalBy: new Map(radicals.map((r) => [r.ch, r])),
    wordBy: new Map(words.map((w) => [w.id, w])),
    sentenceBy: new Map(sentences.map((s) => [s.id, s])),
  }
}

export const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('StoreContext missing')
  return s
}

/** Original characters that are not taught as their own card, but appear as `orig`. */
const ORIG_MEANING: Record<string, string> = { 肉: 'мясо' }

/** Meaning of any component: a radical or a kanji from the set. */
export function componentMeaning(store: Store, el: string): string {
  return store.radicalBy.get(el)?.meaning ?? store.kanjiBy.get(el)?.meanings[0] ?? ORIG_MEANING[el] ?? ''
}

export function componentHref(store: Store, el: string): string | null {
  if (store.kanjiBy.has(el)) return `/kanji/${encodeURIComponent(el)}`
  if (store.radicalBy.has(el)) return `/radical/${encodeURIComponent(el)}`
  return null
}
