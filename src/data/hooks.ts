import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Ids of all items that have been introduced in lessons (`k:休`, `r:亻`). */
export function useLearned(): Set<string> | undefined {
  const ids = useLiveQuery(() => db.cards.toCollection().primaryKeys(), [])
  return ids && new Set(ids)
}

function useMinuteTick() {
  const [tick, setTick] = useState(() => Math.floor(Date.now() / 60000))
  useEffect(() => {
    const t = setInterval(() => setTick(Math.floor(Date.now() / 60000)), 15000)
    return () => clearInterval(t)
  }, [])
  return tick
}

/** Number of cards due now; refreshes every minute so that newly due cards show up. */
export function useDueCount(): number | undefined {
  const tick = useMinuteTick()
  return useLiveQuery(() => db.cards.where('due').belowOrEqual(new Date()).count(), [tick])
}
