// Fills in Russian text missing from data/build/base.json and writes the final public/data/*.json.
//
// Priority: data/ru.overrides.json (manual edits) > data/ru.json (cached translations) > sources.
// Strings missing from all of them are translated through an OpenAI-compatible API when
// OPENAI_API_KEY is set (OPENAI_BASE_URL and OPENAI_MODEL are optional) and cached in data/ru.json.
// Without a key the English text is used as a fallback and listed in the output.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Dataset } from '../src/data/types.ts'
import { applyRadicalFixes } from './lib/radical-fixes.ts'

const ROOT = join(import.meta.dirname, '..')
const DATA = join(ROOT, 'data')
const OUT = join(ROOT, 'public', 'data')

interface RuFile {
  kanji: Record<string, string>
  radicals: Record<string, { meaning: string; mnemonic?: string }>
  words: Record<string, string>
}
interface Overrides {
  kanji?: Record<string, { meanings?: string; mnemonic?: string }>
  radicals?: Record<string, { meaning?: string; mnemonic?: string }>
  words?: Record<string, string>
  /** Russian translation of an example sentence, by sentence id */
  sentences?: Record<string, string>
  /** example sentences dropped from the course, by id (their kanji lists are cleaned too) */
  removeSentences?: number[]
}

const readJson = <T>(file: string, fallback: T): T => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback)
const base = readJson<Dataset | null>(join(DATA, 'build', 'base.json'), null)
if (!base) throw new Error('data/build/base.json not found, run npm run data:build first')
const ru = readJson<RuFile>(join(DATA, 'ru.json'), { kanji: {}, radicals: {}, words: {} })
const ov = readJson<Overrides>(join(DATA, 'ru.overrides.json'), {})

const wordKey = (w: { text: string; reading: string }) => `${w.text}|${w.reading}`

// ---------- collect what is missing ----------
type Job = { kind: 'kanji' | 'radical' | 'word'; key: string; en: string }
const jobs: Job[] = []
for (const k of base.kanji) if (!ru.kanji[k.ch]) jobs.push({ kind: 'kanji', key: k.ch, en: k.meaningsEn.slice(0, 4).join(', ') })
for (const r of base.radicals) if (!ru.radicals[r.ch]) jobs.push({ kind: 'radical', key: r.ch, en: r.meaningEn ?? '' })
for (const w of base.words) if (!w.meaning && !ru.words[wordKey(w)]) jobs.push({ kind: 'word', key: wordKey(w), en: w.meaningEn })

async function translateBatch(batch: Job[]): Promise<Record<string, string>> {
  const prompt = [
    'Переведи на русский краткие словарные значения японских кандзи, радикалов и слов (уровень JLPT N5–N4).',
    'Отвечай только JSON-объектом вида {"<ключ>": "<перевод>"}. Перевод короткий: 1–3 значения через запятую.',
    'Для радикалов давай образное название компонента (например, 亻 → "человек (сбоку)").',
    '',
    ...batch.map((j) => `${j.kind}\t${j.key}\t${j.en}`),
  ].join('\n')
  const res = await fetch(`${process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1'}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  const body = (await res.json()) as { choices: { message: { content: string } }[] }
  return JSON.parse(body.choices[0].message.content)
}

if (jobs.length && process.env.OPENAI_API_KEY) {
  console.log(`Перевожу ${jobs.length} строк через API…`)
  for (let i = 0; i < jobs.length; i += 40) {
    const batch = jobs.slice(i, i + 40)
    const result = await translateBatch(batch)
    for (const j of batch) {
      const t = result[j.key]
      if (!t) continue
      if (j.kind === 'kanji') ru.kanji[j.key] = t
      else if (j.kind === 'radical') ru.radicals[j.key] = { meaning: t }
      else ru.words[j.key] = t
    }
    writeFileSync(join(DATA, 'ru.json'), JSON.stringify(ru, null, 2) + '\n')
  }
}

// ---------- merge ----------
const missing: string[] = []
const split = (s: string) => s.split(/,\s*/).filter(Boolean)

for (const k of base.kanji) {
  const o = ov.kanji?.[k.ch]
  const m = o?.meanings ?? ru.kanji[k.ch]
  if (!m) missing.push(`kanji ${k.ch}`)
  k.meanings = m ? split(m) : k.meaningsEn.slice(0, 3)
  const mn = o?.mnemonic
  if (mn) k.mnemonic = mn
}
for (const r of base.radicals) {
  const o = ov.radicals?.[r.ch]
  const c = ru.radicals[r.ch]
  r.meaning = o?.meaning ?? c?.meaning ?? r.meaningEn ?? ''
  const mn = o?.mnemonic ?? c?.mnemonic
  if (mn) r.mnemonic = mn
  if (!o?.meaning && !c?.meaning) missing.push(`radical ${r.ch}`)
}
// Spelling and reading fixes for words already built into base.json (same table as build-data.ts).
// base.json is not always rebuilt, so the fixes are repeated here; ids and kanji links stay as they are.
const FIX_WORDS: Record<string, [text: string, reading: string]> = {
  '楽む|たのしむ': ['楽しむ', 'たのしむ'],
  '下る|さがる': ['下がる', 'さがる'],
  '真中|まんなか': ['真ん中', 'まんなか'],
  '伯父|おじさん': ['伯父さん', 'おじさん'],
  '反る|かえる': ['反る', 'そる'],
  '消しゴム|けしゴム': ['消しゴム', 'けしごむ'],
  '広東|カントン': ['広東', 'かんとん'],
  '回る、回す|まわる、まわす': ['回る', 'まわる'],
}
const kataToHira = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
for (const w of base.words) {
  const fix = FIX_WORDS[wordKey(w)]
  if (!fix) continue
  const [text, reading] = fix
  // keep the existing furigana split: it is the same kanji with the same reading pattern
  const segs = w.segs.map((s) => ({ ...s }))
  if (w.text === '楽む') segs.splice(0, segs.length, { t: '楽', r: 'たの', k: 'kun' }, { t: 'しむ' })
  else if (w.text === '下る') segs.splice(0, segs.length, { t: '下', r: 'さ', k: 'kun' }, { t: 'がる' })
  else if (w.text === '真中') segs.splice(0, segs.length, { t: '真', r: 'ま', k: 'kun' }, { t: 'ん' }, { t: '中', r: 'なか', k: 'kun' })
  else if (w.text === '伯父') segs.splice(0, segs.length, { t: '伯父', r: 'おじ' }, { t: 'さん' })
  else if (w.text === '反る') segs.splice(0, segs.length, { t: '反', r: 'そ', k: 'kun' }, { t: 'る' })
  else if (w.text === '回る、回す') segs.splice(0, segs.length, { t: '回', r: 'まわ', k: 'kun' }, { t: 'る' })
  else if (w.text === '広東') segs.splice(0, segs.length, { t: '広東', r: 'かんとん' })
  const joined = segs.map((s) => s.t).join('')
  const read = kataToHira(segs.map((s) => s.r ?? s.t).join(''))
  if (joined !== text || read !== kataToHira(reading)) throw new Error(`fix segs mismatch ${w.text}`)
  w.text = text
  w.reading = reading
  w.segs = segs
  w.kanji = [...new Set([...text].filter((c) => base.kanji.some((k) => k.ch === c)))]
}
// the second verb of the glued row, appended so existing word ids do not shift
if (!base.words.some((w) => w.text === '回す' && w.reading === 'まわす')) {
  const src = base.words.find((w) => w.text === '回る' && w.reading === 'まわる')
  if (src) {
    const id = String(Math.max(...base.words.map((w) => Number(w.id))) + 1)
    base.words.push({
      ...src,
      id,
      text: '回す',
      reading: 'まわす',
      segs: [{ t: '回', r: 'まわ', k: 'kun' }, { t: 'す' }],
      meaning: '',
      meaningEn: 'to turn, to rotate; to pass around',
    })
    const host = base.kanji.find((k) => k.ch === '回')
    if (host && !host.words.includes(id)) host.words.push(id)
  }
}

for (const w of base.words) {
  const o = ov.words?.[wordKey(w)]
  if (o) w.meaning = o
  else if (!w.meaning) {
    w.meaning = ru.words[wordKey(w)] ?? ''
    if (!w.meaning) { missing.push(`word ${wordKey(w)}`); w.meaning = w.meaningEn }
  }
}

// sentences: manual translations win; dropped sentences are removed from the list and from every kanji that cites them
const dropped = new Set(ov.removeSentences ?? [])
base.sentences = base.sentences.filter((s) => !dropped.has(s.id))
for (const s of base.sentences) {
  const t = ov.sentences?.[String(s.id)]
  if (t) s.ru = t
}
for (const k of base.kanji) k.sentences = k.sentences.filter((id) => !dropped.has(id))
applyRadicalFixes(base.kanji, base.radicals)

mkdirSync(OUT, { recursive: true })
for (const key of ['kanji', 'radicals', 'words', 'sentences'] as const) {
  writeFileSync(join(OUT, `${key}.json`), JSON.stringify(base[key]))
}
console.log(`public/data: kanji ${base.kanji.length}, radicals ${base.radicals.length}, words ${base.words.length}, sentences ${base.sentences.length}`)
if (missing.length) console.warn(`Без русского перевода (${missing.length}), использован английский:\n  ${missing.join('\n  ')}`)
