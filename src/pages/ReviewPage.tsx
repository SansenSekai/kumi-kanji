import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { dueCards, nextDue } from '../learning/srs'
import { shuffle } from '../learning/exercises'
import { Session, type SessionItem } from '../components/Session'

const BATCH = 30

export function ReviewPage() {
  const [items, setItems] = useState<SessionItem[] | null>(null)
  const [next, setNext] = useState<Date | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    ;(async () => {
      const due = await dueCards(500)
      // most overdue first, then mixed so that one trainer type does not repeat in a row
      due.sort((a, b) => +a.due - +b.due)
      setItems(shuffle(due.slice(0, BATCH)).map((c) => ({ id: c.id })))
      setNext(await nextDue())
    })()
  }, [round])

  // reload as soon as the next card becomes due if that happens soon
  useEffect(() => {
    if (!items || items.length || !next) return
    const wait = +next - Date.now()
    if (wait > 10 * 60000) return
    const t = setTimeout(() => setRound((r) => r + 1), Math.max(wait, 0) + 500)
    return () => clearTimeout(t)
  }, [items, next])

  if (!items) return <div className="loading">…</div>
  if (!items.length) {
    return (
      <div className="empty">
        <h2>Повторять пока нечего</h2>
        {next ? <p>Следующее повторение: {formatWhen(next)}.</p> : <p>Сначала пройдите <Link to="/lessons">урок</Link>.</p>}
        <p>
          А пока можно позаниматься на <Link to="/practice">тренажёрах</Link>.
        </p>
      </div>
    )
  }
  return (
    <Session
      key={round}
      items={items}
      mode="review"
      summaryActions={
        <div className="row center">
          <button className="btn primary" onClick={() => setRound((r) => r + 1)}>
            Продолжить
          </button>
          <Link to="/" className="btn">
            На главную
          </Link>
        </div>
      }
    />
  )
}

export function formatWhen(d: Date) {
  const mins = Math.round((+d - Date.now()) / 60000)
  if (mins <= 0) return 'сейчас'
  if (mins < 60) return `через ${mins} мин`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `через ${hours} ч`
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}
