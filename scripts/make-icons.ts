/**
 * Generates the app icons (public/favicon.svg and PNGs in public/icons) from the KanjiVG outline of 組.
 * The outline is a CC BY-SA 3.0 asset from KanjiVG, cached in scripts/assets.
 * Run: npm run icons
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const asset = join(root, 'scripts/assets/07d44.svg')

if (!existsSync(asset)) {
  mkdirSync(dirname(asset), { recursive: true })
  const res = await fetch('https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/07d44.svg')
  if (!res.ok) throw new Error(`cannot download KanjiVG outline: ${res.status}`)
  writeFileSync(asset, await res.text())
}

const paths = [...readFileSync(asset, 'utf8').matchAll(/<path\s[^>]*?\sd="([^"]+)"/g)].map((m) => m[1])
if (paths.length === 0) throw new Error('no strokes found in the KanjiVG file')

const BG = '#b33a3a'
const FG = '#faf7f2'

/** @param size canvas size, @param radius corner radius, @param glyph share of the canvas the 109-unit glyph box takes up */
function icon(size: number, radius: number, glyph: number): string {
  const scale = (size * glyph) / 109
  const offset = (size - 109 * scale) / 2
  const strokes = paths.map((d) => `<path d="${d}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
<rect width="${size}" height="${size}" rx="${radius}" fill="${BG}"/>
<g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="${FG}" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round">${strokes}</g>
</svg>
`
}

const out = join(root, 'public')
mkdirSync(join(out, 'icons'), { recursive: true })

writeFileSync(join(out, 'favicon.svg'), icon(512, 96, 0.72))

const png = async (name: string, size: number, svg: string) => {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(join(out, 'icons', name))
  console.log('wrote', name)
}

await png('icon-192.png', 192, icon(512, 96, 0.72))
await png('icon-512.png', 512, icon(512, 96, 0.72))
// maskable: full-bleed square, glyph inside the 80% safe zone
await png('icon-maskable-512.png', 512, icon(512, 0, 0.56))
// iOS rounds the corners itself
await png('apple-touch-icon.png', 180, icon(512, 0, 0.66))
