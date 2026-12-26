import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  if (typeof document === 'undefined') return
  cleanup()
  localStorage.clear()
  document.documentElement.lang = ''
  document.documentElement.removeAttribute('data-theme')
})

// Keeps the hidden translation screens covered; translation-hidden.test.tsx covers the default.
vi.mock('../src/lib/features', () => ({ TRANSLATION_ENABLED: true }))
