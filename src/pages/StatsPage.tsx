import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { State } from 'ts-fsrs'
import { db, type ExerciseKind } from '../db/db'
import { useStore } from '../data/store'
import { exportProgress, importProgress, resetProgress } from '../db/backup'
import { updateSettings, useSettings } from '../learning/settings'
import { TRAINERS } from '../learning/exercises'
import { AccountSection } from '../auth/AccountSection'

const kindTitle = (k: ExerciseKind) => (k === 'lesson' ? 'Проверка в уроке' : TRAINERS.find((t) => t.kind === k)?.title)

const DAY = 86400000

export function StatsPage() {
  const store = useStore()
  const settings = useSettings()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  const cards = useLiveQuery(() => db.cards.toArray(), [])
  const logs = useLiveQuery(() => db.logs.where('ts').above(Date.now() - 30 * DAY).toArray(), [])
  const confusions = useLiveQuery(() => db.confusions.orderBy('id').toArray(), [])
  if (!cards || !logs || !confusions) return <div className="loading">…</div>

  const mature = cards.filter((c) => c.state === State.Review && c.stability >= 21).length
  const learning = cards.filter((c) => c.state === State.Learning || c.state === State.Relearning).length
  const today = logs.filter((l) => l.ts > new Date().setHours(0, 0, 0, 0))

  const byKind = new Map<ExerciseKind, { n: number; ok: number }>()
  for (const l of logs) {
    const s = byKind.get(l.exercise) ?? { n: 0, ok: 0 }
    s.n++
    if (l.correct) s.ok++
    byKind.set(l.exercise, s)
  }

  // streak of consecutive days with at least one answer
  const days = new Set(logs.map((l) => new Date(l.ts).toDateString()))
  let streak = 0
  for (let d = new Date(); days.has(d.toDateString()); d = new Date(+d - DAY)) streak++

  const topConfusions = [...confusions].sort((a, b) => b.count - a.count).slice(0, 12)

  const doExport = async () => {
    const blob = await exportProgress()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `kanji-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const doImport = async (file: File) => {
    if (!confirm('Текущий прогресс будет заменён данными из файла. Продолжить?')) return
    try {
      await importProgress(file)
      setMessage('Прогресс загружен.')
    } catch (e) {
      setMessage(`Ошибка: ${(e as Error).message}`)
    }
  }

  return (
    <div className="stats">
      <h1>Прогресс</h1>
      <div className="stat-cards">
        <Stat n={cards.filter((c) => c.type === 'k').length} label={`кандзи из ${store.kanji.length}`} />
        <Stat n={cards.filter((c) => c.type === 'r').length} label={`радикалов из ${store.radicals.length}`} />
        <Stat n={mature} label="закреплено (интервал ≥ 3 нед.)" />
        <Stat n={learning} label="в изучении" />
        <Stat n={today.length} label="ответов сегодня" />
        <Stat n={streak} label="дней подряд" />
      </div>

      <section>
        <h2>Точность за 30 дней</h2>
        {byKind.size === 0 && <p className="muted">Пока нет ответов.</p>}
        {[...byKind].map(([kind, s]) => (
          <div key={kind} className="progress-row">
            <span className="progress-label wide">{kindTitle(kind)}</span>
            <div className="progress">
              <div className="progress-bar" style={{ width: `${(s.ok / s.n) * 100}%` }} />
            </div>
            <span className="muted small">
              {Math.round((s.ok / s.n) * 100)}% из {s.n}
            </span>
          </div>
        ))}
      </section>

      {topConfusions.length > 0 && (
        <section>
          <h2>Чаще всего путаете</h2>
          <div className="confusions">
            {topConfusions.map((c) => (
              <div key={c.id} className="confusion">
                <Link to={`/kanji/${encodeURIComponent(c.target)}`} className="jp">
                  {c.target}
                </Link>
                <span className="muted">≠</span>
                <Link to={`/kanji/${encodeURIComponent(c.chosen)}`} className="jp">
                  {c.chosen}
                </Link>
                <span className="muted small">×{c.count}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2>Настройки</h2>
        <label className="setting">
          <span>Элементов в уроке</span>
          <select value={settings.lessonSize} onChange={(e) => updateSettings({ lessonSize: Number(e.target.value) })}>
            {[3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="setting">
          <span>Проверка черт</span>
          <select value={settings.strokeTolerance} onChange={(e) => updateSettings({ strokeTolerance: Number(e.target.value) })}>
            <option value={1.4}>мягкая</option>
            <option value={1}>обычная</option>
            <option value={0.75}>строгая</option>
          </select>
        </label>
        <label className="setting">
          <span>Фуригана над словами</span>
          <input type="checkbox" checked={settings.furigana} onChange={(e) => updateSettings({ furigana: e.target.checked })} />
        </label>
      </section>

      <AccountSection />

      <section>
        <h2>Данные</h2>
        <p className="muted small">Прогресс сохраняется в вашем аккаунте и синхронизируется между устройствами. Файл можно использовать как резервную копию; загрузка файла заменяет прогресс везде.</p>
        <div className="row">
          <button className="btn" onClick={doExport}>
            Сохранить прогресс в файл
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Загрузить из файла
          </button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
          <button
            className="btn danger"
            onClick={async () => {
              if (confirm('Удалить весь прогресс (и на сервере, и на всех устройствах)? Это нельзя отменить.')) {
                try {
                  await resetProgress()
                  setMessage('Прогресс сброшен.')
                } catch (e) {
                  setMessage(`Ошибка: ${(e as Error).message}`)
                }
              }
            }}
          >
            Сбросить прогресс
          </button>
        </div>
        {message && <p>{message}</p>}
      </section>

      <footer className="credits muted small">
        Куми-Кандзи v{__APP_VERSION__}. 
        Данные: <a href="https://kanjivg.tagaini.net">KanjiVG</a> (CC BY-SA 3.0), KANJIDIC2, JMdict и KRADFILE (
        <a href="https://www.edrdg.org/edrdg/licence.html">EDRDG</a>, CC BY-SA 4.0), предложения <a href="https://tatoeba.org">Tatoeba</a> (CC BY 2.0 FR), списки JLPT{' '}
        <a href="https://github.com/davidluzgouveia/kanji-data">kanji-data</a> и <a href="https://github.com/jamsinclair/open-anki-jlpt-decks">open-anki-jlpt-decks</a>.
      </footer>
    </div>
  )
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="stat">
      <div className="stat-n">{n}</div>
      <div className="stat-label">{label}</div>
    </div>
  )
}
