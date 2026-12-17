import { describe, expect, it } from 'vitest'
import { State } from 'ts-fsrs'
import type { CardRow } from '../db/db'
import { cardToRecord, logToSync, recordToCard, shouldApply, syncToLog } from './model'

const card: CardRow = {
  id: 'k:日',
  type: 'k',
  learnedAt: 5,
  due: new Date('2026-01-02T03:04:05.000Z'),
  stability: 2,
  difficulty: 5,
  elapsed_days: 0,
  scheduled_days: 1,
  learning_steps: 0,
  reps: 1,
  lapses: 0,
  state: State.Review,
  last_review: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: 1234,
  dirty: 1,
}

describe('sync model', () => {
  it('round-trips a card through JSON, restoring dates and dropping bookkeeping', () => {
    const rec = cardToRecord(card)
    expect(rec.key).toBe('k:日')
    expect(rec.updatedAt).toBe(1234)
    expect(rec.data).not.toHaveProperty('dirty')
    expect(rec.data).not.toHaveProperty('id')
    const over = JSON.parse(JSON.stringify(rec))
    const back = recordToCard(over)
    expect(back.due).toBeInstanceOf(Date)
    expect(+back.due).toBe(+card.due)
    expect(+back.last_review!).toBe(+card.last_review!)
    expect(back.dirty).toBe(0)
    expect(back.id).toBe('k:日')
  })

  it('keeps cards without a last review', () => {
    const rec = JSON.parse(JSON.stringify(cardToRecord({ ...card, last_review: undefined })))
    expect(recordToCard(rec).last_review).toBeUndefined()
  })

  it('converts logs both ways', () => {
    const log = { uid: 'u-1', item: 'k:日' as const, exercise: 'gap' as const, correct: true, rating: 3, ts: 99, dirty: 1 as const }
    const back = syncToLog(logToSync(log))
    expect(back).toMatchObject({ uid: 'u-1', item: 'k:日', exercise: 'gap', correct: true, rating: 3, ts: 99, dirty: 0 })
  })

  it('applies incoming rows only when they are newer', () => {
    expect(shouldApply(undefined, 1)).toBe(true)
    expect(shouldApply({ updatedAt: 5 }, 6)).toBe(true)
    expect(shouldApply({ updatedAt: 5 }, 5)).toBe(false)
    expect(shouldApply({ updatedAt: 5, dirty: 1 } as { updatedAt: number }, 4)).toBe(false)
  })
})
