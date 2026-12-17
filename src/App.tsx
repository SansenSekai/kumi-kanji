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

export default function App() {
  const [store, setStore] = useState<Store | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadStore().then(setStore, (e: Error) => setError(e.message))
  }, [])

  if (error) return <div className="empty">{error}</div>
  if (!store) return <div className="loading splash jp">漢</div>

  return (
    <StoreContext.Provider value={store}>
      <HashRouter>
        <ScrollToTop />
        <Nav />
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
            <Route path="*" element={<HomePage />} />
          </Routes>
        </main>
      </HashRouter>
    </StoreContext.Provider>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Nav() {
  const due = useDueCount()
  const items = [
    { to: '/', label: 'Главная', short: 'Главная', icon: '⌂', end: true },
    { to: '/lessons', label: 'Уроки', short: 'Уроки', icon: '学' },
    { to: '/review', label: 'Повторение', short: 'Повтор', icon: '復', badge: due },
    { to: '/practice', label: 'Тренажёры', short: 'Практика', icon: '練' },
    { to: '/browse', label: 'Справочник', short: 'Поиск', icon: '索' },
    { to: '/stats', label: 'Прогресс', short: 'Прогресс', icon: '績' },
  ]
  return (
    <nav className="nav">
      <div className="nav-brand jp">組 Куми-Кандзи</div>
      {items.map((it) => (
        <NavLink key={it.to} to={it.to} end={it.end} className="nav-link">
          <span className="nav-icon jp">{it.icon}</span>
          <span className="nav-label">{it.label}</span>
          <span className="nav-label-short">{it.short}</span>
          {!!it.badge && <span className="badge">{it.badge}</span>}
        </NavLink>
      ))}
    </nav>
  )
}
