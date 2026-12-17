/** Word segment: kana run, or kanji with its reading in this word. */
export interface Seg {
  t: string
  r?: string
  k?: 'on' | 'kun'
}

/** KanjiVG component tree: `s` are stroke indices into `paths`. */
export interface TreeNode {
  el?: string
  orig?: string
  pos?: string
  /** set when a component is split into several groups (e.g. 囗 around 玉) */
  p?: number
  s: number[]
  c: TreeNode[]
}

/** A direct component of a kanji (what the learner assembles it from). */
export interface Part {
  el: string
  orig?: string
  pos?: string
  strokes: number[]
}

export interface Kanji {
  ch: string
  /** level of the textbook the kanji is taught in (5 = N5, 4 = N4, 3 = N3) */
  jlpt: 5 | 4 | 3
  freq: number | null
  meanings: string[]
  meaningsEn: string[]
  on: string[]
  kun: string[]
  paths: string[]
  tree: TreeNode
  parts: Part[]
  /** kanji from the set that use this one as a direct component */
  usedIn: string[]
  words: string[]
  sentences: number[]
  lookalikes: string[]
  mnemonic?: string
}

export interface Radical {
  ch: string
  /** base form for variants like 亻 → 人 */
  orig?: string
  meaning: string
  meaningEn?: string
  mnemonic?: string
  strokeCount: number
  paths: string[]
  /** kanji from the set that use this radical as a direct component */
  usedIn: string[]
}

export interface Word {
  id: string
  text: string
  reading: string
  segs: Seg[]
  meaning: string
  meaningEn: string
  jlpt: 5 | 4 | 3 | null
  kanji: string[]
}

export interface Sentence {
  id: number
  jp: string
  ru: string
  kanji: string[]
}

export interface Dataset {
  kanji: Kanji[]
  radicals: Radical[]
  words: Word[]
  sentences: Sentence[]
}
