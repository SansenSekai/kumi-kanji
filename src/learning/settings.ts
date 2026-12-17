import { useLiveQuery } from 'dexie-react-hooks'
import { db, setSetting } from '../db/db'

export interface Settings {
  /** items per lesson */
  lessonSize: number
  /** stroke matching tolerance multiplier */
  strokeTolerance: number
  /** show furigana above kanji in words */
  furigana: boolean
}

export const DEFAULT_SETTINGS: Settings = { lessonSize: 5, strokeTolerance: 1, furigana: true }

export function useSettings(): Settings {
  const row = useLiveQuery(() => db.settings.get('settings'), [])
  return { ...DEFAULT_SETTINGS, ...(row?.value as Partial<Settings> | undefined) }
}

export async function updateSettings(patch: Partial<Settings>) {
  const row = await db.settings.get('settings')
  await setSetting('settings', { ...DEFAULT_SETTINGS, ...(row?.value as object | undefined), ...patch })
}
