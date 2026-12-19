import { useEffect, useState } from 'react'
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { loadStore, StoreContext, type Store } from './data/store'
import { useDueCount } from './data/hooks'
import { HomePage } from './pages/HomePage'
import { LessonPage } from './pages/LessonPage'
import { ReviewPage } from './pages/ReviewPage'
import { PracticeMenu, PracticePage } from './pages/PracticePage'
import { KanjiPage } from './pages/KanjiPage'
import { RadicalPage } from './pages/RadicalPage'
import { BrowsePage } from './pages/BrowsePage'
import { StatsPage } from './pages/StatsPage'
import { SettingsPage } from './pages/SettingsPage'
import { useApplyTheme } from './learning/settings'
import { applyUpdate, useUpdateAvailable } from './update'
import { installApp, snooze, useInstallHint } from './install'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { AuthScreen } from './auth/AuthScreen'
import { AdminPage } from './pages/AdminPage'
import { AdminUserPage } from './pages/AdminUserPage'
import { AboutPage } from './pages/AboutPage'
import { syncNow, useSyncStatus } from './sync/engine'

export default function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  )
}

function Root() {
  const { status, user } = useAuth()
  const [store, setStore] = useState<Store | null>(null)
  const [error, setError] = useState<string | null>(null)
  useApplyTheme()

  useEffect(() => {
    loadStore().then(setStore, (e: Error) => setError(e.message))
  }, [])

  if (error) return <div className="empty">{error}</div>
  if (!store || status === 'loading') return <div className="loading splash jp">漢</div>

  return (
    <StoreContext.Provider value={store}>
      <HashRouter>
        <ScrollToTop />
        <UpdateBanner />
        <InstallBanner />
        {status === 'out' ? (
          <Routes>
            <Route path="/about" element={<main><AboutPage /></main>} />
            <Route path="*" element={<AuthScreen />} />
          </Routes>
        ) : (
          <>
            <Nav isAdmin={user?.role === 'admin'} />
            <main>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/lessons" element={<LessonPage />} />
                <Route path="/review" element={<ReviewPage />} />
                <Route path="/practice" element={<PracticeMenu />} />
                <Route path="/practice/:kind" element={<PracticePage />} />
                <Route path="/kanji/:ch" element={<KanjiPage />} />
                <Route path="/radical/:ch" element={<RadicalPage />} />
                <Route path="/browse" element={<BrowsePage />} />
                <Route path="/stats" element={<StatsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/about" element={<AboutPage />} />
                {user?.role === 'admin' && <Route path="/admin" element={<AdminPage />} />}
                {user?.role === 'admin' && <Route path="/admin/users/:id" element={<AdminUserPage />} />}
                <Route path="*" element={<HomePage />} />
              </Routes>
            </main>
          </>
        )}
      </HashRouter>
    </StoreContext.Provider>
  )
}

function SyncBadge() {
  const { state, lastSync, error } = useSyncStatus()
  const info = {
    idle: { icon: '✓', title: lastSync ? `Синхронизировано в ${new Date(lastSync).toLocaleTimeString()}` : 'Синхронизация включена' },
    syncing: { icon: '⟳', title: 'Синхронизация…' },
    offline: { icon: '⌁', title: 'Нет соединения: изменения сохранятся на устройстве и отправятся позже' },
    error: { icon: '!', title: `Ошибка синхронизации: ${error ?? ''}` },
  }[state]
  return (
    <button className={`sync-badge ${state}`} title={info.title} aria-label={info.title} onClick={() => void syncNow()}>
      {info.icon}
    </button>
  )
}
function UpdateBanner() {
  const available = useUpdateAvailable()
  if (!available) return null
  return (
    <div className="update-banner">
      <span>Доступна новая версия приложения.</span>
      <button className="btn primary" onClick={() => applyUpdate()}>
        Обновить
      </button>
    </div>
  )
}

function InstallBanner() {
  const hint = useInstallHint()
  if (!hint) return null
  return (
    <div className="update-banner install-banner">
      <span>
        {hint === 'prompt'
          ? 'Установите приложение: иконка на рабочем столе и работа без интернета.'
          : 'Чтобы добавить приложение на экран: «Поделиться» → «На экран Домой».'}
      </span>
      {hint === 'prompt' && (
        <button className="btn primary" onClick={() => void installApp()}>
          Установить
        </button>
      )}
      <button className="btn" onClick={snooze}>
        Не сейчас
      </button>
    </div>
  )
}
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Nav({ isAdmin }: { isAdmin: boolean }) {
  const due = useDueCount()
  const { user } = useAuth()
  const items = [
    { to: '/', label: 'Главная', short: 'Главная', icon: '⌂', end: true },
    { to: '/lessons', label: 'Уроки', short: 'Уроки', icon: '学' },
    { to: '/review', label: 'Повторение', short: 'Повтор', icon: '復', badge: due },
    { to: '/practice', label: 'Тренажёры', short: 'Практика', icon: '練' },
    { to: '/browse', label: 'Справочник', short: 'Поиск', icon: '索' },
    { to: '/stats', label: 'Прогресс', short: 'Прогресс', icon: '績' },
  ]
  const link = (it: { to: string; label: string; short: string; icon: string; end?: boolean; badge?: number }) => (
    <NavLink key={it.to} to={it.to} end={it.end} className="nav-link" title={it.label}>
      <span className="nav-icon jp">{it.icon}</span>
      <span className="nav-label">{it.label}</span>
      <span className="nav-label-short">{it.short}</span>
      {!!it.badge && <span className="badge">{it.badge}</span>}
    </NavLink>
  )
  return (
    <nav className="nav">
      <div className="nav-brand jp">
        組<span className="nav-brand-text"> Куми-Кандзи</span>
      </div>
      <div className="nav-main">{items.map(link)}</div>
      <div className="nav-foot">
        {isAdmin && link({ to: '/admin', label: 'Админка', short: 'Админ', icon: '管' })}
        <div className="nav-user">
          {/* wide screens: a link with the user's name in the sidebar; phones: a round button next to the sync badge */}
          <NavLink to="/settings" className="nav-link nav-settings" title="Настройки и аккаунт">
            <span className="nav-icon">⚙</span>
            <span className="nav-label">{user?.username ?? 'Настройки'}</span>
          </NavLink>
          <NavLink to="/settings" className="sync-badge settings-badge" title="Настройки и аккаунт" aria-label="Настройки и аккаунт">
            ⚙
          </NavLink>
          <SyncBadge />
        </div>
      </div>
    </nav>
  )
}
