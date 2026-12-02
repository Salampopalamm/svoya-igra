import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { IS_DEV_SITE } from './site'
import { observeBrowserFailures } from './feedbackDiagnostics'
const DevBadge = IS_DEV_SITE ? lazy(() => import('./components/DevBadge.tsx')) : null

// Тестовый сайт (ветка dev) помечен везде, чтобы его не спутали с основным
if (IS_DEV_SITE) {
  document.title = 'DEV · Своя игра'
  observeBrowserFailures()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {DevBadge && <Suspense fallback={null}><DevBadge /></Suspense>}
  </StrictMode>,
)
