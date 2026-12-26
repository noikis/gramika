import { useCallback, useEffect, useState } from 'react'
import { TRANSLATION_ENABLED } from '../lib/features'

export const APP_ROUTES = {
  correction: '/correction',
  history: '/history',
  translation: '/translation',
  dictionary: '/dictionary',
} as const

export type AppRoute = keyof typeof APP_ROUTES

function routeFromPath(pathname: string): AppRoute {
  if (pathname === APP_ROUTES.history) return 'history'
  if (TRANSLATION_ENABLED && pathname === APP_ROUTES.translation) return 'translation'
  if (pathname === APP_ROUTES.dictionary) return 'dictionary'
  return 'correction'
}

export function useAppRoute() {
  const [route, setRoute] = useState<AppRoute>(() => routeFromPath(window.location.pathname))

  useEffect(() => {
    function handlePopState() {
      setRoute(routeFromPath(window.location.pathname))
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = useCallback((nextRoute: AppRoute, replace = false) => {
    const nextPath = APP_ROUTES[nextRoute]
    if (window.location.pathname !== nextPath) {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', nextPath)
    }
    setRoute(nextRoute)
  }, [])

  return { route, navigate }
}
