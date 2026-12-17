// Downloads raw dictionaries into data/raw. Re-running skips files that already exist.
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
// @ts-expect-error no types
import Bunzip from 'seek-bzip'

const RAW = join(import.meta.dirname, '..', 'data', 'raw')
mkdirSync(RAW, { recursive: true })

async function get(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`${res.status} ${url}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt >= 3) throw e
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
}

async function file(name: string, url: string, transform?: (b: Buffer) => Buffer) {
  const dest = join(RAW, name)
  if (existsSync(dest)) return
  console.log('↓', name)
  let buf = await get(url)
  if (transform) buf = transform(buf)
  writeFileSync(dest, buf)
}

const bunzip = (b: Buffer) => Buffer.from(Bunzip.decode(b))

/** Downloads a .tgz from the jmdict-simplified release and stores the single JSON inside as `name`. */
async function jmdictAsset(assets: { name: string; browser_download_url: string }[], prefix: string, name: string) {
  const dest = join(RAW, name)
  if (existsSync(dest)) return
  const asset = assets.find((a) => a.name.startsWith(prefix) && a.name.endsWith('.json.tgz'))
  if (!asset) throw new Error(`asset ${prefix} not found`)
  console.log('↓', asset.name)
  const tgz = join(RAW, asset.name)
  writeFileSync(tgz, await get(asset.browser_download_url))
  const tmp = join(RAW, `_tmp_${prefix}`)
  mkdirSync(tmp, { recursive: true })
  execFileSync('tar', ['-xzf', tgz, '-C', tmp])
  const json = readdirSync(tmp).find((f) => f.endsWith('.json'))!
  renameSync(join(tmp, json), dest)
  rmSync(tmp, { recursive: true, force: true })
  rmSync(tgz)
}

async function main() {
  await file('kanji-data.json', 'https://raw.githubusercontent.com/davidluzgouveia/kanji-data/master/kanji.json')
  for (const n of ['n5', 'n4']) {
    await file(`vocab-${n}.csv`, `https://raw.githubusercontent.com/jamsinclair/open-anki-jlpt-decks/main/src/${n}.csv`)
  }

  const rel = JSON.parse((await get('https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest')).toString())
  await jmdictAsset(rel.assets, 'kanjidic2-en', 'kanjidic2.json')
  await jmdictAsset(rel.assets, 'kradfile', 'kradfile.json')
  await jmdictAsset(rel.assets, 'jmdict-eng-common', 'jmdict-eng-common.json')
  await jmdictAsset(rel.assets, 'jmdict-rus', 'jmdict-rus.json')

  const T = 'https://downloads.tatoeba.org/exports/per_language'
  await file('tatoeba-jpn.tsv', `${T}/jpn/jpn_sentences.tsv.bz2`, bunzip)
  await file('tatoeba-rus.tsv', `${T}/rus/rus_sentences.tsv.bz2`, bunzip)
  await file('tatoeba-jpn-rus.tsv', `${T}/jpn/jpn-rus_links.tsv.bz2`, bunzip)

  // KanjiVG: one SVG per N5/N4 kanji plus every component referenced inside them.
  const kd = JSON.parse(readFileSync(join(RAW, 'kanji-data.json'), 'utf8')) as Record<string, { jlpt_new: number | null }>
  const vgDir = join(RAW, 'kanjivg')
  mkdirSync(vgDir, { recursive: true })
  const queue = Object.entries(kd).filter(([, v]) => v.jlpt_new === 5 || v.jlpt_new === 4).map(([k]) => k)
  const seen = new Set<string>()
  const fetchVg = async (ch: string) => {
    const hex = ch.codePointAt(0)!.toString(16).padStart(5, '0')
    const dest = join(vgDir, `${hex}.svg`)
    if (!existsSync(dest)) {
      try {
        writeFileSync(dest, await get(`https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${hex}.svg`))
      } catch {
        writeFileSync(dest, '')
      }
    }
    const svg = readFileSync(dest, 'utf8')
    for (const m of svg.matchAll(/kvg:element="([^"]+)"/g)) {
      for (const c of [m[1]]) if (!seen.has(c)) { seen.add(c); queue.push(c) }
    }
    for (const m of svg.matchAll(/kvg:original="([^"]+)"/g)) {
      if (!seen.has(m[1])) { seen.add(m[1]); queue.push(m[1]) }
    }
  }
  queue.forEach((c) => seen.add(c))
  console.log('↓ KanjiVG')
  while (queue.length) {
    const batch = queue.splice(0, 16)
    await Promise.all(batch.map(fetchVg))
  }
  console.log(`KanjiVG: ${seen.size} files`)
}

main().catch((e) => { console.error(e); process.exit(1) })
