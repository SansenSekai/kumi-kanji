import { describe, expect, it } from 'vitest'
import type { AdminProgressCard, AdminProgressLog, AdminUserProgress } from '../../shared/protocol'
import { summarizeProgress, type Level, type ProgressContext } from './userProgress'

// Saturday 19 Dec 2026, 14:00 local time (the maths is in local days, so the test builds local dates too)
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 12, 19, 14)
const day = (offset: number, h = 12) => at(2026, 12, 19 + offset, h)

const ctx = (assumed: string[] = []): ProgressContext => ({
  kanjiLevel: new Map<string, Level>([
    ['日', 5],
    ['月', 5],
    ['火', 4],
    ['水', 3],
  ]),
  totalKanji: 4,
  totalRadicals: 10,
  assumed: new Set(assumed),
  now: NOW,
})

const card = (id: string, over: Partial<AdminProgressCard> = {}): AdminProgressCard => ({
  id,
  state: 2,
  stability: 5,
  difficulty: 5,
  reps: 3,
  lapses: 0,
  due: day(3),
  learnedAt: day(-1),
  ...over,
})
const log = (ts: number, item: string, correct: boolean, exercise = 'gap'): AdminProgressLog => ({ ts, item, exercise, correct, rating: correct ? 3 : 1 })

const progress = (over: Partial<AdminUserProgress> = {}): AdminUserProgress => ({
  user: { id: 1, username: 'alice', role: 'user', createdAt: day(-50), lastSeenAt: NOW },
  startLevel: 5,
  cards: [],
  logs: [],
  logsFrom: day(-120),
  logsTotal: 0,
  firstLogAt: null,
  confusions: [],
  ...over,
})

describe('summarizeProgress', () => {
  it('handles a learner with no data', () => {
    const s = summarizeProgress(progress(), ctx())
    expect(s.kanjiCards).toBe(0)
    expect(s.streak).toBe(0)
    expect(s.daily).toHaveLength(30)
    expect(s.weekly).toHaveLength(8)
    expect(s.forecast).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(s.levels).toEqual([
      { level: 5, learned: 0, total: 2 },
      { level: 4, learned: 0, total: 1 },
      { level: 3, learned: 0, total: 1 },
    ])
    expect(s.lastAnswerAt).toBeNull()
  })

  it('counts cards by type, level and strength', () => {
    const s = summarizeProgress(
      progress({
        cards: [
          card('k:日', { stability: 30 }), // mature
          card('k:火', { state: 1 }), // learning
          card('r:亻', { state: 3 }), // relearning
          card('k:水', { state: 0 }),
        ],
      }),
      ctx(),
    )
    expect(s.kanjiCards).toBe(3)
    expect(s.radicalCards).toBe(1)
    expect(s.mature).toBe(1)
    expect(s.learning).toBe(2)
    expect(s.levels.map((l) => l.learned)).toEqual([1, 1, 1])
  })

  it('counts a streak that ends today or yesterday, and breaks on a gap', () => {
    const logs = [log(day(-4), 'k:日', true), log(day(-2), 'k:日', true), log(day(-1), 'k:日', true), log(day(0, 9), 'k:日', true)]
    expect(summarizeProgress(progress({ logs }), ctx()).streak).toBe(3)
    // nothing yet today: yesterday still counts, the streak is not lost until the day is over
    expect(summarizeProgress(progress({ logs: logs.slice(0, 3) }), ctx()).streak).toBe(2)
    expect(summarizeProgress(progress({ logs: [log(day(-3), 'k:日', true)] }), ctx()).streak).toBe(0)
  })

  it('builds daily and weekly tallies and per-trainer accuracy', () => {
    const logs = [
      log(day(-1), 'k:日', true, 'gap'),
      log(day(-1), 'k:日', false, 'gap'),
      log(day(0, 8), 'k:月', true, 'stroke'),
      log(day(-40), 'k:月', true, 'gap'), // outside 30 days, but inside the 8 weeks
    ]
    const s = summarizeProgress(progress({ logs, logsTotal: 4 }), ctx())
    expect(s.answersToday).toBe(1)
    expect(s.activeDays30).toBe(2)
    expect(s.daily[29]).toMatchObject({ n: 1, ok: 1 })
    expect(s.daily[28]).toMatchObject({ n: 2, ok: 1 })
    expect(s.daily[0].n).toBe(0)
    expect(s.byExercise).toEqual([
      { kind: 'gap', n: 2, ok: 1 },
      { kind: 'stroke', n: 1, ok: 1 },
    ])
    // Saturday 19th belongs to the week starting Monday 14th; 13th is the Sunday before it
    const last = s.weekly[7]
    expect(new Date(last.start).getDate()).toBe(14)
    expect(last.n).toBe(3)
    expect(s.weekly.reduce((a, w) => a + w.n, 0)).toBe(4)
    expect(s.lastAnswerAt).toBe(day(0, 8))
  })

  it('finds weak items: at least 3 answers in 30 days and at least one miss, worst first', () => {
    const logs = [
      ...[true, false, false].map((ok, i) => log(day(-i), 'k:日', ok)),
      ...[true, true, false, true].map((ok, i) => log(day(-i), 'k:月', ok)),
      ...[true, true, true].map((ok, i) => log(day(-i), 'k:火', ok)), // perfect: not weak
      log(day(0), 'k:水', false), // too few answers
    ]
    const s = summarizeProgress(progress({ logs, cards: [card('k:日', { lapses: 2 })] }), ctx())
    expect(s.weak.map((w) => w.id)).toEqual(['k:日', 'k:月'])
    expect(s.weak[0]).toMatchObject({ n: 3, ok: 1, lapses: 2 })
    expect(s.weak[1].lapses).toBe(0)
  })

  it('does not count assumed items as learned by working', () => {
    const cards = [
      card('k:日', { learnedAt: day(-1) }),
      card('k:月', { learnedAt: day(-1) }),
      card('k:火', { learnedAt: day(-9) }), // previous week
      card('r:亻', { learnedAt: day(-30) }), // outside the last 4 weeks
    ]
    const s = summarizeProgress(progress({ cards }), ctx(['k:日']))
    expect(s.assumedCards).toBe(1)
    // weeks run Monday to Sunday; the 14th..20th is the current one
    expect(s.learnedPerWeek).toEqual([0, 0, 1, 1])
  })

  it('forecasts reviews: overdue ones fall into today', () => {
    const cards = [
      card('k:日', { due: day(-5) }), // overdue
      card('k:月', { due: day(0, 20) }), // later today
      card('k:火', { due: day(1, 10) }),
      card('k:水', { due: day(6, 23) }),
      card('r:亻', { due: day(7, 1) }), // beyond the window
      card('r:人', { due: null }),
    ]
    const s = summarizeProgress(progress({ cards }), ctx())
    expect(s.forecast).toEqual([2, 1, 0, 0, 0, 0, 1])
    expect(s.dueNow).toBe(1)
  })

  it('keeps the most frequent confusions only', () => {
    const confusions = Array.from({ length: 12 }, (_, i) => ({ target: String(i), chosen: 'x', count: i + 1, last: 0 }))
    const s = summarizeProgress(progress({ confusions }), ctx())
    expect(s.confusions).toHaveLength(10)
    expect(s.confusions[0].count).toBe(12)
  })
})
