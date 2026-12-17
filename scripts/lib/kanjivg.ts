import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export interface VgNode {
  el?: string
  orig?: string
  pos?: string
  part?: number
  radical?: boolean
  strokes: number[]
  children: VgNode[]
}

export interface VgKanji {
  paths: string[]
  root: VgNode
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

export function vgFile(dir: string, ch: string) {
  return join(dir, `${ch.codePointAt(0)!.toString(16).padStart(5, '0')}.svg`)
}

export function parseKanjiVG(dir: string, ch: string): VgKanji | null {
  const file = vgFile(dir, ch)
  if (!existsSync(file)) return null
  const svg = readFileSync(file, 'utf8')
  const start = svg.indexOf('<g id="kvg:StrokePaths')
  if (start < 0) return null
  const body = svg.slice(start, svg.indexOf('<g id="kvg:StrokeNumbers'))

  const paths: string[] = []
  const stack: VgNode[] = [{ strokes: [], children: [] }]
  for (const m of body.matchAll(/<g\b[^>]*>|<\/g>|<path\b[^>]*\/>/g)) {
    const tag = m[0]
    if (tag.startsWith('</g')) {
      const node = stack.pop()!
      stack[stack.length - 1].children.push(node)
      stack[stack.length - 1].strokes.push(...node.strokes)
    } else if (tag.startsWith('<g')) {
      const part = attr(tag, 'kvg:part')
      stack.push({
        el: attr(tag, 'kvg:element'),
        orig: attr(tag, 'kvg:original'),
        pos: attr(tag, 'kvg:position'),
        part: part ? Number(part) : undefined,
        radical: attr(tag, 'kvg:radical') != null || undefined,
        strokes: [],
        children: [],
      })
    } else {
      paths.push(attr(tag, 'd')!)
      stack[stack.length - 1].strokes.push(paths.length - 1)
    }
  }
  // stack[0] -> StrokePaths group -> kanji root group
  const outer = stack[0].children[0]
  const root = outer?.children[0] ?? outer
  if (!root || paths.length === 0) return null
  return { paths, root }
}

export interface Part {
  el: string
  orig?: string
  pos?: string
  strokes: number[]
}

/** Direct named components of a node; unnamed groups are flattened, split parts are merged. */
export function directParts(node: VgNode): Part[] {
  const out: Part[] = []
  const visit = (n: VgNode) => {
    for (const c of n.children) {
      if (!c.el) { visit(c); continue }
      const existing = c.part != null ? out.find((p) => p.el === c.el) : undefined
      if (existing) existing.strokes.push(...c.strokes)
      else out.push({ el: c.el, orig: c.orig, pos: c.pos, strokes: [...c.strokes] })
    }
  }
  visit(node)
  for (const p of out) p.strokes.sort((a, b) => a - b)
  return out
}

export function compactTree(n: VgNode): unknown {
  return {
    el: n.el,
    ...(n.orig ? { orig: n.orig } : {}),
    ...(n.pos ? { pos: n.pos } : {}),
    ...(n.part != null ? { p: n.part } : {}),
    s: n.strokes,
    c: n.children.map(compactTree),
  }
}
