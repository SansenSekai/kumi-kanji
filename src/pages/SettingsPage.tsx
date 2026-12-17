import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { exportProgress, importProgress, resetProgress } from '../db/backup'
import { updateSettings, useSettings, type Theme } from '../learning/settings'
import { AccountSection } from '../auth/AccountSection'
import { ProfileSection } from '../auth/ProfileSection'
import { LevelSection } from './LevelSection'
import { HowItWorks } from './HowItWorks'

export function SettingsPage() {
  const settings = useSettings()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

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
    <div className="settings-page">
      <h1>Настройки</h1>

      <ProfileSection />

      <section>
        <h2>Оформление</h2>
        <label className="setting">
          <span>Тема</span>
          <select value={settings.theme} onChange={(e) => updateSettings({ theme: e.target.value as Theme })}>
            <option value="auto">как на устройстве</option>
            <option value="light">светлая</option>
            <option value="dark">тёмная</option>
          </select>
        </label>
      </section>

      <section>
        <h2>Обучение</h2>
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

      <LevelSection />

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

      <HowItWorks />

      <footer className="credits muted small">
        Куми-Кандзи v{__APP_VERSION__} · <Link to="/about">О проекте, правила и источники данных</Link>
      </footer>
    </div>
  )
}
