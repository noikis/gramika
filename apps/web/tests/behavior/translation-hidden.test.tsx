import { render, renderHook, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TranslationAction } from '../../src/components/translation/TranslationAction'
import { LocaleProvider } from '../../src/i18n/use-locale'
import { useAppRoute } from '../../src/routing/use-app-route'

vi.unmock('../../src/lib/features')

it('offers no translate action while translation is shut down', () => {
  render(
    <LocaleProvider>
      <TranslationAction
        scope="original"
        getText={() => 'Привет'}
        translation={{ pending: false, translate: vi.fn() }}
      />
    </LocaleProvider>,
  )

  expect(screen.queryByRole('button')).toBeNull()
})

it('does not open the translation page from its address', () => {
  window.history.replaceState({}, '', '/translation')

  const { result } = renderHook(() => useAppRoute())

  expect(result.current.route).toBe('correction')
  window.history.replaceState({}, '', '/')
})
