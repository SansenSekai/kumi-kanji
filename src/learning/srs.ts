import { createEmptyCard, fsrs, Rating, type Grade } from 'ts-fsrs'
import { db, type CardRow, type ExerciseKind, type ItemId } from '../db/db'
import { parseId } from './curriculum'

const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: true })

export { Rating }

/** Outcome of a single exercise attempt. */
export interface Outcome {
  correct: boolean
  /** number of wrong attempts before success */
  mistakes: number
  /** a hint or the answer was shown */
  hinted: boolean
}

export function ratingOf(o: Outcome): Grade {
  if (!o.correct || o.hinted) return Rating.Again
  if (o.mistakes > 0) return Rating.Hard
  return Rating.Good
}

export async function learnedIds(): Promise<Set<string>> {
  return new Set(await db.cards.toCollection().primaryKeys())
}

/** Creates cards for items introduced in a lesson and applies the lesson quiz result. */
export async function learn(id: ItemId, outcome: Outcome) {
  const now = new Date()
  const empty = createEmptyCard(now)
  const { card } = scheduler.next(empty, now, ratingOf(outcome))
  await db.cards.put({ ...card, id, type: parseId(id).type, learnedAt: now.getTime() })
  await log(id, 'lesson', outcome)
}

export async function grade(id: ItemId, exercise: ExerciseKind, outcome: Outcome) {
  const row = await db.cards.get(id)
  if (row) {
    const { card } = scheduler.next(row, new Date(), ratingOf(outcome))
    await db.cards.put({ ...row, ...card })
  }
  await log(id, exercise, outcome)
}

/** Records an attempt without touching the schedule (free practice). */
export function log(id: ItemId, exercise: ExerciseKind, outcome: Outcome) {
  return db.logs.add({ item: id, exercise, correct: outcome.correct && !outcome.hinted, rating: ratingOf(outcome), ts: Date.now() })
}

export async function recordConfusion(target: string, chosen: string) {
  const id = `${target}|${chosen}`
  const row = await db.confusions.get(id)
  await db.confusions.put({ id, target, chosen, count: (row?.count ?? 0) + 1, last: Date.now() })
}

export async function confusionsFor(target: string): Promise<string[]> {
  const rows = await db.confusions.where('target').equals(target).toArray()
  return rows.sort((a, b) => b.count - a.count).map((r) => r.chosen)
}

export async function dueCards(limit = 100): Promise<CardRow[]> {
  return db.cards.where('due').belowOrEqual(new Date()).limit(limit).toArray()
}

export async function nextDue(): Promise<Date | null> {
  const first = await db.cards.orderBy('due').first()
  return first ? first.due : null
}
