/** Points are in KanjiVG coordinates (0..109). */
export interface Pt {
  x: number
  y: number
}

const N = 32
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

export function polylineLength(pts: Pt[]) {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i])
  return l
}

/** Resamples a polyline to `n` points evenly spaced along its length. */
export function resample(pts: Pt[], n = N): Pt[] {
  if (pts.length === 0) return []
  if (pts.length === 1) return Array.from({ length: n }, () => ({ ...pts[0] }))
  const total = polylineLength(pts)
  if (total === 0) return Array.from({ length: n }, () => ({ ...pts[0] }))
  const step = total / (n - 1)
  const out: Pt[] = [{ ...pts[0] }]
  let acc = 0
  let prev = pts[0]
  for (let i = 1; i < pts.length && out.length < n; ) {
    const cur = pts[i]
    const d = dist(prev, cur)
    if (acc + d >= step && d > 0) {
      const t = (step - acc) / d
      const q = { x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) }
      out.push(q)
      prev = q
      acc = 0
    } else {
      acc += d
      prev = cur
      i++
    }
  }
  while (out.length < n) out.push({ ...pts[pts.length - 1] })
  return out
}

const cache = new Map<string, Pt[]>()
let measurer: SVGPathElement | null = null

/** Samples a KanjiVG path `d` into points using the browser SVG engine. */
export function samplePath(d: string, n = N): Pt[] {
  const key = `${n}|${d}`
  const hit = cache.get(key)
  if (hit) return hit
  if (!measurer) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', '0')
    svg.setAttribute('height', '0')
    svg.style.position = 'absolute'
    svg.style.visibility = 'hidden'
    measurer = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    svg.appendChild(measurer)
    document.body.appendChild(svg)
  }
  measurer.setAttribute('d', d)
  const len = measurer.getTotalLength()
  const pts = Array.from({ length: n }, (_, i) => {
    const p = measurer!.getPointAtLength((len * i) / (n - 1))
    return { x: p.x, y: p.y }
  })
  cache.set(key, pts)
  return pts
}

export interface MatchResult {
  ok: boolean
  /** shape and place are right, but drawn from the wrong end */
  reversed: boolean
  /** mean point distance, lower is better */
  score: number
  reason?: string
}

function meanDist(a: Pt[], b: Pt[]) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += dist(a[i], b[i])
  return s / a.length
}

function directionSimilarity(a: Pt[], b: Pt[]) {
  let s = 0
  let n = 0
  for (let i = 1; i < a.length; i++) {
    const ax = a[i].x - a[i - 1].x, ay = a[i].y - a[i - 1].y
    const bx = b[i].x - b[i - 1].x, by = b[i].y - b[i - 1].y
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by)
    if (la < 1e-6 || lb < 1e-6) continue
    s += (ax * bx + ay * by) / (la * lb)
    n++
  }
  return n ? s / n : 1
}

/**
 * Compares a drawn stroke with the expected one. `tolerance` > 1 is more forgiving.
 * Both shapes are compared as resampled polylines: mean distance, endpoints, length and direction.
 */
export function matchStroke(drawn: Pt[], expected: Pt[], tolerance = 1): MatchResult {
  const u = resample(drawn)
  const e = resample(expected)
  const lenU = polylineLength(u)
  const lenE = polylineLength(e)
  const short = lenE < 22

  const maxMean = (12 + 0.07 * lenE) * tolerance
  const maxEnd = (16 + 0.1 * lenE) * tolerance
  const [minRatio, maxRatio] = short ? [0.25, 3.5 * tolerance] : [0.5 / tolerance, 1.8 * tolerance]
  const minDir = short ? -0.2 : 0.55 / tolerance

  const evaluate = (target: Pt[]) => {
    const mean = meanDist(u, target)
    const startD = dist(u[0], target[0])
    const endD = dist(u[u.length - 1], target[target.length - 1])
    const dir = directionSimilarity(u, target)
    return { mean, ok: mean <= maxMean && startD <= maxEnd && endD <= maxEnd && dir >= minDir }
  }

  const ratio = lenU / Math.max(lenE, 1)
  const fwd = evaluate(e)
  if (ratio < minRatio) return { ok: false, reversed: false, score: fwd.mean, reason: 'Черта слишком короткая' }
  if (ratio > maxRatio) return { ok: false, reversed: false, score: fwd.mean, reason: 'Черта слишком длинная' }
  if (fwd.ok) return { ok: true, reversed: false, score: fwd.mean }
  const rev = evaluate([...e].reverse())
  if (rev.ok && !short) return { ok: false, reversed: true, score: rev.mean, reason: 'Черта нарисована в обратном направлении' }
  return { ok: false, reversed: false, score: fwd.mean, reason: 'Не та черта или не на своём месте' }
}
