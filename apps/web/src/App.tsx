import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { Button } from './components/ui/button'
import { CorrectionPage } from './pages/CorrectionPage'
import { useWorkspacePersistence } from './hooks/use-workspace-persistence'
import { HistoryPage } from './pages/HistoryPage'
import { Icon } from './components/ui/icon'
import { AppSettings } from './components/settings/AppSettings'
import { notify } from './lib/notifications'
import { InstallApp } from './components/settings/InstallApp'
import { useLocale } from './i18n/use-locale'
import { clearExplicitLocale } from './i18n'
import type { HistoryDetail } from '@gramota/contracts'
import './styles/app-shell.css'
import './styles/correction.css'
import './styles/results.css'
import './styles/correction-mobile.css'
import { LoginScreen } from './components/auth/LoginScreen'
import { authClient } from './auth-client'
import { useAppRoute } from './routing/use-app-route'
import { useTranslation } from './hooks/use-translation'
import type { TranslationActionState } from './components/translation/TranslationAction'
import { TranslationPage } from './pages/TranslationPage'
import { DictionaryPage } from './pages/DictionaryPage'
import './styles/language-pages.css'
import { TRANSLATION_ENABLED } from './lib/features'

function App() {
  const session = authClient.useSession()
  if (session.isPending) return <div className="auth-loading" aria-busy="true" />
  const userId = session.data?.user?.id
  if (!userId) return <LoginScreen />
  return <AuthenticatedApp key={userId} userId={userId} />
}

function AuthenticatedApp({ userId }: { userId: string }) {
  const { locale, setLocale, resetLocale, t, message } = useLocale()
  const { draft, correction, theme, setTheme, clearStoredWorkspace, restoreHistory } =
    useWorkspacePersistence(userId)
  const { route, navigate } = useAppRoute()
  const [historyWrites, setHistoryWrites] = useState(0)
  const translation = useTranslation(null, locale)
  const translationAction: TranslationActionState = {
    pending: translation.pending,
    translate(scope, text, selected, sourceLanguage) {
      correction.tools.close()
      navigate('translation')
      translation.translate(scope, text, selected, sourceLanguage ?? correction.language)
    },
  }
  const isBusy =
    correction.pending ||
    correction.copying ||
    translation.pending ||
    draft.pending ||
    historyWrites > 0

  useEffect(() => {
    const { pathname } = window.location
    if (pathname === '/' || (!TRANSLATION_ENABLED && pathname === '/translation'))
      navigate('correction', true)
  }, [navigate])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    function updateThemeColor() {
      const isDark = theme === 'dark' || (theme === 'system' && system.matches)
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', isDark ? '#161819' : '#f5f3ec')
    }
    updateThemeColor()
    system.addEventListener('change', updateThemeColor)
    return () => system.removeEventListener('change', updateThemeColor)
  }, [theme])

  function newCorrection() {
    if (isBusy || !correction.reset()) return
    correction.dictionary.clear()
    correction.tools.close()
    draft.edit('')
    navigate('correction')
    requestAnimationFrame(() => {
      draft.inputRef.current?.focus()
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }

  function showCorrection() {
    correction.tools.close()
    navigate('correction')
  }

  function showHistory() {
    correction.tools.close()
    navigate('history')
  }

  function showTranslation() {
    if (route === 'translation') return
    correction.tools.close()
    if (!translation.saved) translation.open('original', draft.text, correction.language)
    navigate('translation')
  }

  function showDictionary() {
    correction.tools.close()
    navigate('dictionary')
  }

  function openHistory(detail: HistoryDetail) {
    if (isBusy || !restoreHistory(detail)) return
    navigate('correction')
  }

  function clearLocalData() {
    if (isBusy) return
    if (!clearStoredWorkspace()) return
    navigate('correction')
    translation.clear()
    translation.resetTarget()
    setTheme('system')
    clearExplicitLocale()
    resetLocale()
    notify(message('workspaceCleared'), true)
  }

  return (
    <div className={route === 'history' ? 'shell' : 'shell writing-shell'}>
      <header className="app-header">
        <span className="brand" role="img" aria-label="Грамика" lang="ru">
          <img className="brand-mark" src="/gramika-brand.png" width="48" height="48" alt="" />
          <span className="brand-word" aria-hidden="true">
            рамика
          </span>
        </span>
        <nav
          aria-label={[
            t('correction'),
            ...(TRANSLATION_ENABLED ? [t('translation')] : []),
            t('dictionary'),
            t('history'),
          ].join(' / ')}
        >
          <Button
            type="button"
            variant="ghost"
            aria-current={route === 'correction' ? 'page' : undefined}
            onClick={showCorrection}
          >
            <Icon name="correction" /> {t('correction')}
          </Button>
          {TRANSLATION_ENABLED && (
            <Button
              type="button"
              variant="ghost"
              aria-current={route === 'translation' ? 'page' : undefined}
              onClick={showTranslation}
            >
              <Icon name="translate" /> {t('translation')}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            aria-current={route === 'dictionary' ? 'page' : undefined}
            onClick={showDictionary}
          >
            <Icon name="book" /> {t('dictionary')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            aria-current={route === 'history' ? 'page' : undefined}
            onClick={showHistory}
          >
            <Icon name="history" /> {t('history')}
          </Button>
        </nav>
        <div className="header-actions">
          <InstallApp hasCompletedCorrection={correction.hasCompletedCorrection} isBusy={isBusy} />
          <div className="desktop-settings">
            <AppSettings
              theme={theme}
              onThemeChange={setTheme}
              onClear={clearLocalData}
              isBusy={isBusy}
              locale={locale}
              onLocaleChange={setLocale}
              translationTarget={translation.target}
              onTranslationTargetChange={translation.setTarget}
              onSignOut={() => void authClient.signOut()}
            />
          </div>
        </div>
      </header>
      <main>
        {route === 'correction' && correction.interrupted && (
          <aside className="local-data-controls" aria-label={t('correction')}>
            <p>{t('interruptedNotice')}</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                correction.dismissInterrupted()
                showHistory()
              }}
            >
              {t('history')}
            </Button>
          </aside>
        )}
        {route === 'history' ? (
          <HistoryPage
            onDeleted={correction.forgetHistoryEntry}
            onOpen={openHistory}
            isBusy={isBusy}
            onCopyingChange={(isCopying) =>
              setHistoryWrites((count) => count + (isCopying ? 1 : -1))
            }
          />
        ) : route === 'translation' ? (
          <TranslationPage translation={translation} />
        ) : route === 'dictionary' ? (
          <DictionaryPage />
        ) : (
          <CorrectionPage
            draft={draft}
            correction={{ ...correction, translation: translationAction }}
            onNew={newCorrection}
            isBusy={isBusy}
          />
        )}
      </main>
      <nav className="mobile-bottom-nav" aria-label={t('mobileNavigation')}>
        {TRANSLATION_ENABLED && (
          <Button
            type="button"
            variant="ghost"
            aria-current={route === 'translation' ? 'page' : undefined}
            onClick={showTranslation}
          >
            <Icon name="translate" />
            <span>{t('translation')}</span>
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          aria-current={route === 'correction' ? 'page' : undefined}
          onClick={showCorrection}
        >
          <Icon name="correction" />
          <span>{t('correction')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-current={route === 'dictionary' ? 'page' : undefined}
          onClick={showDictionary}
        >
          <Icon name="book" />
          <span>{t('dictionary')}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-current={route === 'history' ? 'page' : undefined}
          onClick={showHistory}
        >
          <Icon name="history" />
          <span>{t('history')}</span>
        </Button>
      </nav>
      <Toaster
        position="bottom-center"
        theme={theme}
        className="app-toaster"
        visibleToasts={1}
        toastOptions={{
          style: {
            background: 'var(--surface-raised)',
            color: 'var(--text)',
            border: 'var(--border-width) solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            boxShadow: 'none',
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--text-sm)',
            fontWeight: 400,
            padding: 'var(--space-3) var(--space-4)',
          },
        }}
      />
    </div>
  )
}

export default App
