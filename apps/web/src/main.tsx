import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App.tsx'
import { LocaleProvider } from './i18n/use-locale'
import { SpeechProvider } from './hooks/use-speech-synthesis'

const Gallery =
  import.meta.env.MODE === 'development' && window.location.pathname === '/design-system'
    ? lazy(() => import('./pages/DesignSystemGallery'))
    : null

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <SpeechProvider>
          {Gallery ? (
            <Suspense>
              <Gallery />
            </Suspense>
          ) : (
            <App />
          )}
        </SpeechProvider>
      </LocaleProvider>
    </QueryClientProvider>
  </StrictMode>,
)
