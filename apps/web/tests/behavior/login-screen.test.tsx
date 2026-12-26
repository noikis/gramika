import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { LoginScreen } from '../../src/components/auth/LoginScreen'
import { LocaleProvider } from '../../src/i18n/use-locale'

const signIn = vi.hoisted(() => vi.fn())
vi.mock('../../src/auth-client', () => ({
  authClient: { signIn: { email: signIn }, signUp: { email: vi.fn() } },
}))

it('shows a translated message for wrong credentials', async () => {
  localStorage.setItem('gramika.interface-locale', 'ru')
  signIn.mockResolvedValue({
    error: { code: 'INVALID_EMAIL_OR_PASSWORD', status: 401, message: 'Invalid email or password' },
  })
  const user = userEvent.setup()
  render(
    <LocaleProvider>
      <LoginScreen />
    </LocaleProvider>,
  )

  await user.type(screen.getByRole('textbox'), 'relative@example.test')
  await user.type(document.querySelector('input[type="password"]')!, 'wrong password')
  await user.click(screen.getByRole('button', { name: 'Войти' }))

  expect((await screen.findByRole('status')).textContent).toBe('Неверная почта или пароль.')
})
