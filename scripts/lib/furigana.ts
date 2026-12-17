export interface Seg {
  /** surface text */
  t: string
  /** reading (only for kanji segments) */
  r?: string
  /** kind of reading for single-kanji segments */
  k?: 'on' | 'kun'
}

export const isKanji = (c: string) => /[\u3400-\u9fff\uf900-\ufaff々]/.test(c)
export const kataToHira = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

const VOICED: Record<string, string[]> = {
  か: ['が'], き: ['ぎ'], く: ['ぐ'], け: ['げ'], こ: ['ご'],
  さ: ['ざ'], し: ['じ'], す: ['ず'], せ: ['ぜ'], そ: ['ぞ'],
  た: ['だ'], ち: ['ぢ', 'じ'], つ: ['づ', 'ず'], て: ['で'], と: ['ど'],
  は: ['ば', 'ぱ'], ひ: ['び', 'ぴ'], ふ: ['ぶ', 'ぷ'], へ: ['べ', 'ぺ'], ほ: ['ぼ', 'ぽ'],
}

export interface Readings { on: string[]; kun: string[] }

function variants(r: string): string[] {
  const out = new Set([r])
  for (const v of VOICED[r[0]] ?? []) out.add(v + r.slice(1))
  for (const x of [...out]) {
    if (x.length > 1 && 'つくちきうり'.includes(x.at(-1)!)) out.add(x.slice(0, -1) + 'っ')
  }
  return [...out]
}

/** Godan verb ending → its i-row (masu-stem) form, used in compounds: 入る → 入り口. */
const I_ROW: Record<string, string> = { う: 'い', く: 'き', ぐ: 'ぎ', す: 'し', つ: 'ち', ぬ: 'に', ぶ: 'び', む: 'み', る: 'り' }

function candidates(rd: Readings | undefined): { r: string; k: 'on' | 'kun' }[] {
  if (!rd) return []
  const res: { r: string; k: 'on' | 'kun' }[] = []
  for (const on of rd.on) for (const v of variants(kataToHira(on))) res.push({ r: v, k: 'on' })
  for (const kun of rd.kun) {
    const [stem, okuri] = kun.replace(/^-|-$/g, '').split('.')
    for (const v of variants(stem)) res.push({ r: v, k: 'kun' })
    const iForm = okuri && I_ROW[okuri.at(-1)!]
    if (iForm) for (const v of variants(stem + okuri.slice(0, -1) + iForm)) res.push({ r: v, k: 'kun' })
    if (okuri?.length > 1 && okuri.endsWith('る')) for (const v of variants(stem + okuri.slice(0, -1))) res.push({ r: v, k: 'kun' })
  }
  // longest first so that greedy alignment prefers full readings
  return res.sort((a, b) => b.r.length - a.r.length).filter((x, i, a) => a.findIndex((y) => y.r === x.r && y.k === x.k) === i)
}

/** Splits a word into segments, assigning a reading to every kanji. Falls back to grouping unknown kanji runs. */
export function align(text: string, reading: string, dict: (c: string) => Readings | undefined): Seg[] {
  const rd = kataToHira(reading)
  const chars = [...text]

  const solve = (i: number, j: number): Seg[] | null => {
    if (i === chars.length) return j === rd.length ? [] : null
    const c = chars[i]
    if (!isKanji(c)) {
      if (kataToHira(c) !== rd[j]) return null
      const rest = solve(i + 1, j + 1)
      return rest && [{ t: c }, ...rest]
    }
    const src = c === '々' && i > 0 ? chars[i - 1] : c
    for (const cand of candidates(dict(src))) {
      if (rd.startsWith(cand.r, j)) {
        const rest = solve(i + 1, j + cand.r.length)
        if (rest) return [{ t: c, r: cand.r, k: cand.k }, ...rest]
      }
    }
    return null
  }

  const exact = solve(0, 0)
  if (exact) return mergeKana(exact)

  // fallback: kana anchors split the word, kanji runs get whatever reading lies between anchors
  const segs: Seg[] = []
  let j = 0
  for (let i = 0; i < chars.length; ) {
    if (!isKanji(chars[i])) {
      segs.push({ t: chars[i] })
      j++
      i++
      continue
    }
    let e = i
    while (e < chars.length && isKanji(chars[e])) e++
    const nextKana = e < chars.length ? kataToHira(chars[e]) : null
    let k = nextKana ? rd.indexOf(nextKana, j + (e - i)) : rd.length
    if (k < 0) k = rd.length
    segs.push({ t: chars.slice(i, e).join(''), r: rd.slice(j, k) })
    j = k
    i = e
  }
  return mergeKana(segs)
}

function mergeKana(segs: Seg[]): Seg[] {
  const out: Seg[] = []
  for (const s of segs) {
    const last = out.at(-1)
    if (!s.r && last && !last.r) last.t += s.t
    else out.push({ ...s })
  }
  return out
}
