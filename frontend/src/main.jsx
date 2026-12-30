import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider } from '@mui/material'
import App from './App.jsx'
import { lazy, Suspense } from 'react'
const StudyPage = lazy(() => import('./components/StudyPage.jsx'))
const studyMode = new URLSearchParams(location.search).get('study')
import { theme } from './design/theme.js'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {studyMode ? (
        <main style={{ maxWidth: 1200, margin: 'auto' }}>
          <Suspense fallback="読み込み中…">
            <StudyPage standalone={studyMode} />
          </Suspense>
        </main>
      ) : (
        <App />
      )}
    </ThemeProvider>
  </StrictMode>,
)
