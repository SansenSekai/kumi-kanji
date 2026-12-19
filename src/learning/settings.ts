import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, setSetting } from '../db/db'

export type Theme = 'auto' | 'light' | 'dark'

export interface Settings {
  /** items per lesson */
  lessonSize: number
  /** stroke matching tolerance multiplier */
  strokeTolerance: number
  /** show furigana above kanji in words */
  furigana: boolean
  /** colour scheme; `auto` follows the device */
  theme: Theme
  /** the level the learner started from (the items below it were marked as known) */
  startLevel: 5 | 4
}

export const DEFAULT_SETTINGS: Settings = { lessonSize: 5, strokeTolerance: 1, furigana: true, theme: 'auto', startLevel: 5 }

export function useSettings(): Settings {
  const row = useLiveQuery(() => db.settings.get('settings'), [])
  const s = { ...DEFAULT_SETTINGS, ...(row?.value as Partial<Settings> | undefined) }
  // 3 was a start level of the N3 book, which now belongs to N4 (the course has no N3)
  if ((s.startLevel as number) === 3) s.startLevel = 4
  return s
}

export async function updateSettings(patch: Partial<Settings>) {
  const row = await db.settings.get('settings')
  await setSetting('settings', { ...DEFAULT_SETTINGS, ...(row?.value as object | undefined), ...patch })
}

const THEME_KEY = 'kk.theme'

export function applyTheme(theme: Theme) {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.dataset.theme = theme
}

/** Applies the stored theme before the first render, so there is no flash of the wrong colours. */
export function applyCachedTheme() {
  const t = localStorage.getItem(THEME_KEY)
  applyTheme(t === 'light' || t === 'dark' ? t : 'auto')
}

/** Keeps the document theme in line with the (synced) setting. */
export function useApplyTheme() {
  // wrapped in an object so that "still loading" (undefined) differs from "no setting stored yet"
  const stored = useLiveQuery(async () => ({ theme: ((await db.settings.get('settings'))?.value as Partial<Settings> | undefined)?.theme }), [])
  useEffect(() => {
    if (!stored) return // keep what the cache applied until the database has answered
    const t: Theme = stored.theme === 'light' || stored.theme === 'dark' ? stored.theme : 'auto'
    localStorage.setItem(THEME_KEY, t)
    applyTheme(t)
  }, [stored])
}
