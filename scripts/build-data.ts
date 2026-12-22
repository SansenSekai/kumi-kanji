// Builds data/build/base.json from raw dictionaries. Russian text that is not available
// in the sources is left empty and filled in by scripts/translate.ts.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseKanjiVG, directParts, compactTree, type Part } from './lib/kanjivg.ts'
import { applyRadicalFixes } from './lib/radical-fixes.ts'
import { align, isKanji, type Readings } from './lib/furigana.ts'
import type { Dataset, Kanji, Radical, Word, Sentence, TreeNode } from '../src/data/types.ts'

const ROOT = join(import.meta.dirname, '..')
const RAW = join(ROOT, 'data', 'raw')
const OUT = join(ROOT, 'data', 'build')
const read = (f: string) => readFileSync(join(RAW, f), 'utf8')
const json = (f: string) => JSON.parse(read(f))

// ---------- kanji list ----------
// The set and its learning order come from the textbooks (data/order.json); `level` is the book's level.
const kanjiData = json('kanji-data.json') as Record<string, { jlpt_new: number | null; freq: number | null }>
const orderGroups = JSON.parse(readFileSync(join(ROOT, 'data', 'order.json'), 'utf8')) as { level: 5 | 4; title: string; kanji: string }[]
const setList = orderGroups.flatMap((g) => [...g.kanji].map((ch) => ({ ch, jlpt: g.level, freq: kanjiData[ch]?.freq ?? null })))
if (new Set(setList.map((k) => k.ch)).size !== setList.length) throw new Error('duplicate kanji in data/order.json')
const inSet = new Set(setList.map((k) => k.ch))

interface KdChar {
  literal: string
  misc: { strokeCounts: number[] }
  readingMeaning?: { groups: { readings: { type: string; value: string }[]; meanings: { lang: string; value: string }[] }[] }
}
const kanjidic = new Map<string, KdChar>((json('kanjidic2.json').characters as KdChar[]).map((c) => [c.literal, c]))
// rare or non-Japanese-word readings from KANJIDIC2 that only confuse a learner (franc, metre, ruble, archaic ones)
const DROP_READINGS = new Set(['フラン', 'デシメートル', 'るうぶる', 'それ', 'みたまや', 'うれえるさま', 'からくり', 'きざはし', 'ぼち'])
// words whose furigana alignment fails or that are not useful for learners
const SKIP_WORDS = new Set(['お金持ち|おかねもち', 'お金持ち|かねもち', 'Ｘ線|エックスせん'])
const readingsOf = (ch: string): Readings | undefined => {
  const g = kanjidic.get(ch)?.readingMeaning?.groups ?? []
  const r = g.flatMap((x) => x.readings)
  if (!r.length) return undefined
  const keep = (x: { value: string }) => !DROP_READINGS.has(x.value)
  return {
    on: r.filter((x) => x.type === 'ja_on' && keep(x)).map((x) => x.value),
    kun: r.filter((x) => x.type === 'ja_kun' && keep(x) && !/[\u30a0-\u30ff]/.test(x.value)).map((x) => x.value),
  }
}
const meaningsEn = (ch: string) =>
  (kanjidic.get(ch)?.readingMeaning?.groups ?? []).flatMap((g) => g.meanings).filter((m) => m.lang === 'en').map((m) => m.value)

const krad = json('kradfile.json').kanji as Record<string, string[]>

// ---------- strokes and components ----------
const VG = join(RAW, 'kanjivg')
const kanji: Kanji[] = []
const radicalUse = new Map<string, { orig?: string; usedIn: string[]; sample: { paths: string[]; part: Part } }>()

for (const { ch, jlpt, freq } of setList) {
  const vg = parseKanjiVG(VG, ch)
  if (!vg) throw new Error(`no KanjiVG for ${ch}`)
  const parts = directParts(vg.root).filter((p) => p.el !== ch)
  const rd = readingsOf(ch)!
  kanji.push({
    ch, jlpt, freq,
    meanings: [],
    meaningsEn: meaningsEn(ch),
    on: rd.on,
    kun: rd.kun,
    paths: vg.paths,
    tree: compactTree(vg.root) as TreeNode,
    parts,
    usedIn: [], words: [], sentences: [], lookalikes: [],
  })
  for (const p of parts) {
    if (inSet.has(p.el)) continue
    const r = radicalUse.get(p.el) ?? { orig: p.orig, usedIn: [], sample: { paths: vg.paths, part: p } }
    r.usedIn.push(ch)
    radicalUse.set(p.el, r)
  }
}
const kanjiMap = new Map(kanji.map((k) => [k.ch, k]))
for (const k of kanji) for (const p of k.parts) kanjiMap.get(p.el)?.usedIn.push(k.ch)

const radicals: Radical[] = [...radicalUse].map(([ch, r]) => {
  const own = parseKanjiVG(VG, ch)
  const paths = own?.paths ?? r.sample.part.strokes.map((i) => r.sample.paths[i])
  const en = meaningsEn(ch).length ? meaningsEn(ch) : r.orig ? meaningsEn(r.orig) : []
  return {
    ch,
    ...(r.orig ? { orig: r.orig } : {}),
    meaning: '',
    ...(en.length ? { meaningEn: en.slice(0, 3).join(', ') } : {}),
    strokeCount: paths.length,
    paths,
    usedIn: r.usedIn,
  }
})

// ---------- words ----------
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

interface JmWord { id: string; kanji: { text: string; common: boolean }[]; kana: { text: string; common: boolean }[]; sense: { gloss: { text: string }[] }[] }
const jmRus = json('jmdict-rus.json').words as JmWord[]
const jmEng = json('jmdict-eng-common.json').words as JmWord[]
const rusIndex = new Map<string, JmWord[]>()
for (const w of jmRus) for (const k of w.kanji) rusIndex.set(k.text, [...(rusIndex.get(k.text) ?? []), w])

function cleanRu(s: string): string[] {
  s = s.replace(/^\d+\)\s*/, '')
  for (let prev = ''; prev !== s; ) { prev = s; s = s.replace(/\([^()]*\)/g, '') }
  s = s.replace(/\{[^}]*\}/g, '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').replace(/\s+([,;.])/g, '$1')
  return s
    .split(/;\s*/)
    .map((x) => x.trim().replace(/^[\s,:.]+|[\s,:.]+$/g, ''))
    .filter((x) => /[а-яё]/i.test(x) && !/[\u3040-\u30ff\u4e00-\u9fff]|\d/.test(x))
}

function russianFor(text: string, reading: string): string {
  const cands = (rusIndex.get(text) ?? []).filter((w) => w.kana.some((k) => k.text === reading))
  const w = cands[0] ?? rusIndex.get(text)?.[0]
  if (!w) return ''
  const glosses = w.sense.flatMap((s) => s.gloss.map((g) => g.text))
  // the first numbered sense (and its unnumbered lines) holds the core meaning
  const out: string[] = []
  for (const g of glosses) {
    if (out.length && /^\d+\)/.test(g)) break
    if (/^[{～]|^\(ср\.\)/.test(g)) continue
    out.push(...cleanRu(g))
  }
  return [...new Set(out)].slice(0, 3).join('; ').slice(0, 90)
}

const words: Word[] = []
const wordKey = new Set<string>()
// Mistakes in the source vocab lists (checked against JMdict): wrong spelling or reading.
// Applied before the word is built, so furigana and the kanji links follow the corrected form.
const FIX_WORDS: Record<string, [text: string, reading: string]> = {
  '楽む|たのしむ': ['楽しむ', 'たのしむ'], // missing okurigana in vocab-n4
  '下る|さがる': ['下がる', 'さがる'], // さがる is written 下がる; 下る is くだる
  '真中|まんなか': ['真ん中', 'まんなか'],
  '伯父|おじさん': ['伯父さん', 'おじさん'], // the list paired 伯父 with the reading of 伯父さん
  '反る|かえる': ['反る', 'そる'], // the gloss is "to warp", which is そる; かえる means "to return"
  '消しゴム|けしゴム': ['消しゴム', 'けしごむ'],
  '広東|カントン': ['広東', 'かんとん'],
}
function addWord(text: string, reading: string, en: string, jlpt: 5 | 4 | 3 | null): Word | undefined {
  const tidy = (s: string) => s.replace(/[～〜]/g, '').replace(/[(（][^)）]*[)）]/g, '').replace(/\s+/g, '')
  text = tidy(text)
  reading = tidy(reading)
  const fix = FIX_WORDS[`${text}|${reading}`]
  if (fix) [text, reading] = fix
  if (reading.endsWith('する') && !text.endsWith('する')) reading = reading.slice(0, -2)
  if (!text || !reading || !/[\u4e00-\u9fff]/.test(text)) return
  const key = `${text}|${reading}`
  if (SKIP_WORDS.has(key)) return
  if (wordKey.has(key)) return words.find((w) => `${w.text}|${w.reading}` === key)
  const ks = [...new Set([...text].filter((c) => inSet.has(c)))]
  if (!ks.length) return
  wordKey.add(key)
  const w: Word = {
    id: String(words.length),
    text, reading,
    segs: align(text, reading, readingsOf),
    meaning: russianFor(text, reading),
    meaningEn: en,
    jlpt,
    kanji: ks,
  }
  words.push(w)
  return w
}

for (const [file, lvl] of [['vocab-n5.csv', 5], ['vocab-n4.csv', 4], ['vocab-n3.csv', 3]] as const) {
  for (const [expr, reading, meaning] of parseCsv(read(file)).slice(1)) {
    if (!expr) continue
    const text = expr.split(/;\s*/)[0]
    const rd = reading.split(/;\s*/)[0]
    // one list row glues two verbs together: 回る、回す / まわる、まわす
    if (text.includes('、') && rd.includes('、')) {
      const ts = text.split('、')
      const rs = rd.split('、')
      if (ts.length === rs.length) ts.forEach((t, i) => addWord(t, rs[i], meaning, lvl))
      continue
    }
    addWord(text, rd, meaning, lvl)
  }
}

const vocabCount = (ch: string) => words.filter((w) => w.kanji.includes(ch)).length
for (const k of kanji) {
  if (vocabCount(k.ch) >= 3) continue
  const extra = jmEng
    .filter((w) => w.kanji[0]?.common && w.kanji[0].text.includes(k.ch))
    .filter((w) => [...w.kanji[0].text].every((c) => !isKanji(c) || inSet.has(c)) && w.kanji[0].text.length <= 3)
    .sort((a, b) => a.kanji[0].text.length - b.kanji[0].text.length)
  for (const w of extra) {
    if (vocabCount(k.ch) >= 4) break
    addWord(w.kanji[0].text, w.kana[0].text, w.sense[0].gloss.slice(0, 3).map((g) => g.text).join(', '), null)
  }
}

for (const k of kanji) {
  k.words = words
    .filter((w) => w.kanji.includes(k.ch))
    .sort((a, b) => (b.jlpt ?? 0) - (a.jlpt ?? 0) || a.text.length - b.text.length)
    .slice(0, 8)
    .map((w) => w.id)
}

// ---------- sentences (Tatoeba jpn-rus) ----------
const tsv = (f: string) => read(f).split('\n').map((l) => l.replace(/\r$/, '').split('\t'))
const links = new Map<string, string>()
for (const [jp, ru] of tsv('tatoeba-jpn-rus.tsv')) if (jp && ru && !links.has(jp)) links.set(jp, ru)
const ruIds = new Set(links.values())
const ruText = new Map<string, string>()
for (const [id, , text] of tsv('tatoeba-rus.tsv')) if (ruIds.has(id)) ruText.set(id, text)

const sentences: Sentence[] = []
const perKanji = new Map<string, number>()
const jpRows = tsv('tatoeba-jpn.tsv')
  .filter(([id, , t]) => t && links.has(id) && ruText.has(links.get(id)!))
  .filter(([, , t]) => t.length >= 4 && t.length <= 22 && !/[A-Za-zＡ-Ｚａ-ｚ0-9０-９]/.test(t))
  .filter(([, , t]) => [...t].every((c) => !isKanji(c) || inSet.has(c)) && [...t].some((c) => inSet.has(c)))
  .sort((a, b) => a[2].length - b[2].length)
for (const [id, , t] of jpRows) {
  const ks = [...new Set([...t].filter((c) => inSet.has(c)))]
  if (ks.every((c) => (perKanji.get(c) ?? 0) >= 6)) continue
  const s: Sentence = { id: Number(id), jp: t, ru: ruText.get(links.get(id)!)!, kanji: ks }
  sentences.push(s)
  for (const c of ks) {
    perKanji.set(c, (perKanji.get(c) ?? 0) + 1)
    if ((perKanji.get(c) ?? 0) <= 6) kanjiMap.get(c)!.sentences.push(s.id)
  }
}

// ---------- look-alikes ----------
const curated = JSON.parse(readFileSync(join(ROOT, 'data', 'lookalikes.json'), 'utf8')) as string[][]
const comps = (ch: string) => new Set([...(krad[ch] ?? []), ...(kanjiMap.get(ch)?.parts.map((p) => p.el) ?? [])])
for (const a of kanji) {
  const ca = comps(a.ch)
  const scored: [string, number][] = []
  for (const b of kanji) {
    if (a === b) continue
    const cb = comps(b.ch)
    const shared = [...ca].filter((x) => cb.has(x)).length
    if (!shared) continue
    const jac = shared / new Set([...ca, ...cb]).size
    const strokeDiff = Math.abs(a.paths.length - b.paths.length)
    scored.push([b.ch, jac - strokeDiff * 0.05])
  }
  const fromCurated = curated.filter((g) => g.includes(a.ch)).flat().filter((c) => c !== a.ch && inSet.has(c))
  const auto = scored.filter(([, s]) => s >= 0.4).sort((x, y) => y[1] - x[1]).map(([c]) => c)
  a.lookalikes = [...new Set([...fromCurated, ...auto])].slice(0, 6)
}

// ---------- output ----------
applyRadicalFixes(kanji, radicals)
const data: Dataset = { kanji, radicals, words, sentences }
mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'base.json'), JSON.stringify(data))
const missingWords = words.filter((w) => !w.meaning).length
console.log(`kanji ${kanji.length}, radicals ${radicals.length}, words ${words.length} (без русского: ${missingWords}), sentences ${sentences.length}`)
console.log('radicals:', radicals.map((r) => r.ch + (r.orig ? `(${r.orig})` : '')).join(' '))
