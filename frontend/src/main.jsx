import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { CssBaseline, ThemeProvider } from '@mui/material'
import App from './App.jsx'
import ModeHub from './components/ModeHub.jsx'
import { lazy, Suspense } from 'react'
const StudyPage = lazy(() => import('./components/StudyPage.jsx'))
const query = new URLSearchParams(location.search)
const screenMode = query.get('mode')
const direct = query.get('study')
const studyMode =
  direct || (['teacher', 'student'].includes(screenMode) ? screenMode : null)
import { createAppTheme } from './design/theme.js'
import { ModeContext } from './design/Controls.jsx'
import { useState, useMemo, useEffect } from 'react'

function Root() {
  const [mode, setMode] = useState(() =>
    localStorage.getItem('appearance') === 'dark' ? 'dark' : 'light',
  )
  const theme = useMemo(() => createAppTheme(mode), [mode])
  useEffect(() => {
    localStorage.setItem('appearance', mode)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme.palette.background.default)
  }, [mode, theme])
  return (
    <ModeContext.Provider
      value={() => setMode(mode === 'light' ? 'dark' : 'light')}
    >
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {studyMode ? (
          <main style={{ maxWidth: 1480, margin: 'auto' }}>
            <Suspense fallback="読み込み中…">
              <StudyPage standalone={studyMode} connected={!direct} />
            </Suspense>
          </main>
        ) : screenMode === 'admin' || screenMode === 'exhibit' ? (
          <App exhibit={screenMode === 'exhibit'} />
        ) : (
          <ModeHub />
        )}
      </ThemeProvider>
    </ModeContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
