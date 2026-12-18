import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { initUpdates } from './update.ts'
import { initInstall } from './install.ts'
import { applyCachedTheme } from './learning/settings.ts'
import './styles.css'

initUpdates()
initInstall()
applyCachedTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
