/** Learner metrics for the admin view. Pure functions: the server sends compact rows, everything is counted here. */
import { State } from 'ts-fsrs'
import type { AdminUserProgress } from '../../shared/protocol'

export type Level = 5 | 4 | 3

export interface ProgressContext {
  /** level of each kanji character */
  kanjiLevel: Map<string, Level>
  /** how many kanji and radicals exist in the course */
  totalKanji: number
  totalRadicals: number
  /** items marked as known when the learner chose a start level (not learned by working) */
  assumed: Set<string>
  now: number
}

export interface Tally {
  n: number
  ok: number
}

export interface ProgressSummary {
  kanjiCards: number
  radicalCards: number
  /** of the cards above, those that only exist because a start level was chosen */
  assumedCards: number
  mature: number
  learning: number
  levels: { level: Level; learned: number; total: number }[]

  answersTotal: number
  firstAnswerAt: number | null
  lastAnswerAt: number | null
  answersToday: number
  streak: number
  activeDays30: number

  /** last 30 days, oldest first; `day` is the local midnight */
  daily: (Tally & { day: number })[]
  /** last 8 weeks (Monday based), oldest first */
  weekly: (Tally & { start: number })[]
  /** answers of the last 30 days per trainer */
  byExercise: (Tally & { kind: string })[]
  /** items learned by working (not assumed) in each of the last 4 weeks, oldest first */
  learnedPerWeek: number[]
  /** reviews due: index 0 is today (including overdue), then the next six days */
  forecast: number[]
  /** reviews that can be done right now */
  dueNow: number
  /** items answered at least 3 times in the last 30 days, the worst accuracy first */
  weak: (Tally & { id: string; lapses: number })[]
  confusions: { target: string; chosen: string; count: number }[]
}

export const startOfDay = (ts: number) => new Date(ts).setHours(0, 0, 0, 0)

function addDays(ts: number, days: number): number {
  const d = new Date(ts)
  d.setDate(d.getDate() + days)
  return +d
}

/** Monday 00:00 of the week the timestamp falls in. */
function startOfWeek(ts: number): number {
  const d = new Date(startOfDay(ts))
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return +d
}

function tally<K>(map: Map<K, Tally>, key: K, ok: boolean) {
  const t = map.get(key) ?? { n: 0, ok: 0 }
  t.n++
  if (ok) t.ok++
  map.set(key, t)
}

export function summarizeProgress(p: AdminUserProgress, ctx: ProgressContext): ProgressSummary {
  const { now } = ctx
  const today = startOfDay(now)

  const kanjiCards = p.cards.filter((c) => c.id.startsWith('k:'))
  const radicalCards = p.cards.filter((c) => c.id.startsWith('r:'))
  const levels = ([5, 4, 3] as const).map((level) => ({
    level,
    learned: kanjiCards.filter((c) => ctx.kanjiLevel.get(c.id.slice(2)) === level).length,
    total: [...ctx.kanjiLevel.values()].filter((l) => l === level).length,
  }))

  // answers
  const from30 = addDays(today, -29)
  const logs30 = p.logs.filter((l) => l.ts >= from30)
  const dailyMap = new Map<number, Tally>()
  for (const l of logs30) tally(dailyMap, startOfDay(l.ts), l.correct)
  const daily = Array.from({ length: 30 }, (_, i) => {
    const day = addDays(from30, i)
    const t = dailyMap.get(day) ?? { n: 0, ok: 0 }
    return { day, n: t.n, ok: t.ok }
  })

  const thisWeek = startOfWeek(now)
  const weekly = Array.from({ length: 8 }, (_, i) => ({ start: addDays(thisWeek, (i - 7) * 7), n: 0, ok: 0 }))
  for (const l of p.logs) {
    const w = weekly.find((x) => l.ts >= x.start && l.ts < addDays(x.start, 7))
    if (!w) continue
    w.n++
    if (l.correct) w.ok++
  }

  const byKind = new Map<string, Tally>()
  const byItem = new Map<string, Tally>()
  for (const l of logs30) {
    tally(byKind, l.exercise, l.correct)
    tally(byItem, l.item, l.correct)
  }
  const lapses = new Map(p.cards.map((c) => [c.id, c.lapses]))
  const weak = [...byItem]
    .filter(([, t]) => t.n >= 3 && t.ok < t.n)
    .map(([id, t]) => ({ id, ...t, lapses: lapses.get(id) ?? 0 }))
    .sort((a, b) => a.ok / a.n - b.ok / b.n || b.n - a.n)
    .slice(0, 10)

  // streak: consecutive days with an answer, ending today (or yesterday: today is not over yet)
  const activeDays = new Set(p.logs.map((l) => startOfDay(l.ts)))
  let streak = 0
  for (let d = activeDays.has(today) ? today : addDays(today, -1); activeDays.has(d); d = addDays(d, -1)) streak++

  // learning pace
  const learnedByWork = p.cards.filter((c) => !ctx.assumed.has(c.id) && c.learnedAt > 0)
  const learnedPerWeek = Array.from({ length: 4 }, (_, i) => {
    const start = addDays(thisWeek, (i - 3) * 7)
    const end = addDays(start, 7)
    return learnedByWork.filter((c) => c.learnedAt >= start && c.learnedAt < end).length
  })

  // forecast
  const forecast = Array.from({ length: 7 }, (_, i) => {
    const end = addDays(today, i + 1)
    const start = i === 0 ? -Infinity : addDays(today, i)
    return p.cards.filter((c) => c.due !== null && c.due >= start && c.due < end).length
  })
  const dueNow = p.cards.filter((c) => c.due !== null && c.due <= now).length

  return {
    kanjiCards: kanjiCards.length,
    radicalCards: radicalCards.length,
    assumedCards: p.cards.filter((c) => ctx.assumed.has(c.id)).length,
    mature: p.cards.filter((c) => c.state === State.Review && c.stability >= 21).length,
    learning: p.cards.filter((c) => c.state === State.Learning || c.state === State.Relearning).length,
    levels,

    answersTotal: p.logsTotal,
    firstAnswerAt: p.firstLogAt,
    lastAnswerAt: p.logs.length ? p.logs.reduce((m, l) => Math.max(m, l.ts), 0) : null,
    answersToday: p.logs.filter((l) => l.ts >= today).length,
    streak,
    activeDays30: daily.filter((d) => d.n > 0).length,

    daily,
    weekly,
    byExercise: [...byKind].map(([kind, t]) => ({ kind, ...t })),
    learnedPerWeek,
    forecast,
    dueNow,
    weak,
    confusions: [...p.confusions].sort((a, b) => b.count - a.count).slice(0, 10),
  }
}
