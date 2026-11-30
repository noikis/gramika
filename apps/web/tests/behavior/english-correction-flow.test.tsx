import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { CorrectionConfig, DEFAULT_MODEL_ID, MODELS, type HistoryDetail } from '@gramota/contracts'
import App from '../../src/App'
import { LOCALE_STORAGE_KEY } from '../../src/i18n'
import { LocaleProvider } from '../../src/i18n/use-locale'
import { loadWorkspace } from '../../src/lib/workspace-storage'
import { correctionResult } from '../unit/fixtures'

vi.mock('../../src/auth-client', () => ({
  authClient: { useSession: () => ({ isPending: false, data: { user: { id: 'fixture-user' } } }) },
}))
vi.mock('../../src/components/ui/speech-button', () => ({
  SpeechButton: ({ lang }: { lang: string }) => (
    <button type="button" aria-label={'Speech ' + lang} />
  ),
}))

const original = "She don't like coffee."
const english = correctionResult({
  language: 'en',
  originalText: original,
  correctedText: "She doesn't like coffee.",
  correctionId: '00000000-0000-4000-8000-000000000101',
  requestId: '00000000-0000-4000-8000-000000000102',
})
const russian = correctionResult()
const config = CorrectionConfig.parse({
  modelId: DEFAULT_MODEL_ID,
  models: MODELS,
  maxInputCharacters: 5000,
  timeoutMs: 60000,
  available: true,
})

beforeEach(() => {
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: vi.fn(),
  })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  window.history.replaceState({}, '', '/correction')
  localStorage.setItem(LOCALE_STORAGE_KEY, 'en')
})

function renderApp(mobile = false) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: mobile && query === '(max-width: 720px)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

const selector = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Text language' })
const editor = () =>
  screen.getByLabelText<HTMLTextAreaElement>('Original', { selector: 'textarea' })

it.each([false, true])(
  'restores separate drafts, modes and results across language switches and reloads (mobile=%s)',
  async (mobile) => {
    const calls: object[] = []
    let finish!: (response: Response) => void
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/correction-config') return Response.json(config)
        if (url === '/api/corrections') {
          const body = JSON.parse(init?.body as string)
          calls.push(body)
          if (body.language === 'ru') return Response.json({ ...russian, mode: body.mode })
          return new Promise<Response>((resolve) => {
            finish = resolve
          })
        }
        throw new Error('Unexpected request to ' + url)
      }),
    )
    const app = renderApp(mobile)
    expect(screen.queryByRole('region', { name: 'Result' })).toBeNull()
    expect(selector().value).toBe('ru')
    expect(editor().lang).toBe('ru')
    expect(screen.getByRole('button', { name: 'Speech ru-RU' })).toBeTruthy()
    fireEvent.change(editor(), { target: { value: russian.originalText } })
    await user.click(screen.getByRole('radio', { name: 'Rewrite' }))
    const correct = screen.getByRole<HTMLButtonElement>('button', { name: 'Correct' })
    await waitFor(() => expect(correct.disabled).toBe(false))
    await user.click(correct)
    await screen.findByRole('region', { name: 'Result' })
    if (mobile) {
      const original = screen.getByRole('button', { name: 'Original' })
      expect(original.getAttribute('aria-expanded')).toBe('false')
      expect(editor().closest('[hidden]')).toBeTruthy()
      await user.click(original)
      expect(editor().closest('[hidden]')).toBeNull()
      expect(editor().value).toBe(russian.originalText)
      const originalEditor = screen.getByRole('region', { name: 'Original' })
      expect(within(originalEditor).queryByRole('button', { name: 'Dictionary' })).toBeNull()
      expect(originalEditor.querySelector('.draft-character-count')).toBeNull()
    }
    fireEvent.change(selector(), { target: { value: 'ru' } })
    expect(document.querySelector('.result-changes')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: 'Text' }))
    await user.selectOptions(selector(), 'en')
    expect(editor().value).toBe('')
    expect(editor().lang).toBe('en')
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Strict' }).checked).toBe(true)
    expect(screen.queryByRole('button', { name: 'Speech ru-RU' })).toBeNull()
    expect(
      within(screen.getByRole('region', { name: 'Original' })).queryByRole('button', {
        name: 'Dictionary',
      }),
    ).toBeNull()
    expect(document.querySelector('.result-changes')).toBeNull()
    expect(calls).toHaveLength(1)
    fireEvent.change(editor(), { target: { value: original } })
    await user.click(screen.getByRole('button', { name: 'Correct' }))
    expect(selector().disabled).toBe(true)
    expect(calls[1]).toEqual({
      text: original,
      language: 'en',
      mode: 'strict',
      modelId: DEFAULT_MODEL_ID,
      forceRefresh: false,
    })
    finish(Response.json(english))
    await waitFor(() =>
      expect(document.querySelector('.result-changes')?.getAttribute('lang')).toBe('en'),
    )
    expect(selector().disabled).toBe(false)
    await user.selectOptions(selector(), 'ru')
    expect(editor().value).toBe(russian.originalText)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Text' }).checked).toBe(true)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result' }).value).toBe(
      russian.correctedText,
    )
    await user.selectOptions(selector(), 'en')
    expect(editor().value).toBe(original)
    expect(document.querySelector('.result-changes')?.getAttribute('lang')).toBe('en')
    app.unmount()

    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr')
    renderApp(mobile)
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Langue du texte' }).value).toBe(
      'en',
    )
    expect(document.documentElement.lang).toBe('fr')
    expect(document.querySelector('.result-changes')?.getAttribute('lang')).toBe('en')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Langue du texte' }), 'ru')
    expect(document.querySelector<HTMLTextAreaElement>('#original')?.value).toBe(
      russian.originalText,
    )
    expect(document.querySelector<HTMLTextAreaElement>('.result-text')?.value).toBe(
      russian.correctedText,
    )
    const { workspace } = loadWorkspace()
    expect(workspace?.workspaces.ru.mode).toBe('gentle-rewrite')
    expect(workspace?.workspaces.en.mode).toBe('strict')
  },
)

it('restores English history into the editor and keeps its language for opinion, regeneration and variants', async () => {
  const date = '2026-01-01T00:00:00.000Z'
  const saved: HistoryDetail = {
    id: english.correctionId,
    language: 'en',
    originalText: original,
    createdAt: date,
    lastUsedAt: date,
    requests: [
      {
        id: english.requestId,
        requestedModel: DEFAULT_MODEL_ID,
        mode: 'strict',
        correctedText: english.correctedText,
        status: 'succeeded',
        errorCode: null,
        errorMessage: null,
        returnedModel: null,
        provider: null,
        openrouterGenerationId: null,
        promptVersion: 'en-strict-v1',
        parameters: {},
        startedAt: date,
        endedAt: date,
        appRequestTimeMs: 10,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        reasoningTokens: null,
        cachedInputTokens: null,
        cacheWriteTokens: null,
        costUsd: null,
        generationTimeMs: null,
        upstreamInferenceCostUsd: null,
        upstreamPromptCostUsd: null,
        upstreamCompletionCostUsd: null,
        routingStrategy: null,
        routingRegion: null,
        routingAttempt: null,
        isByok: null,
        finishReason: null,
      },
    ],
  }
  const calls: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/correction-config') return Response.json(config)
      if (url === '/api/history/search')
        return Response.json({
          items: [
            {
              id: saved.id,
              language: 'en',
              preview: original,
              createdAt: date,
              lastUsedAt: date,
              models: [DEFAULT_MODEL_ID],
            },
          ],
          total: 1,
          page: 1,
          models: [DEFAULT_MODEL_ID],
        })
      if (url === '/api/history/' + saved.id) return Response.json(saved)
      if (url === '/api/explanations/lookup') return Response.json({ result: null })
      if (url === '/api/corrections') {
        const body = JSON.parse(init?.body as string)
        calls.push(body)
        return Response.json({
          ...english,
          requestId: '00000000-0000-4000-8000-00000000011' + calls.length,
          mode: body.mode,
          modelId: body.modelId,
        })
      }
      return Response.json({}, { status: 404 })
    }),
  )
  const user = userEvent.setup()
  renderApp()
  fireEvent.change(editor(), { target: { value: russian.originalText } })
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'History' }))
  const preview = await screen.findByText(original, { selector: '.history-preview' })
  const summary = preview.closest('summary')!
  expect(within(summary).getByText(/English/)).toBeTruthy()
  await user.click(preview)
  await user.click(await screen.findByRole('button', { name: 'Open in editor' }))
  expect(editor().value).toBe(original)
  expect(selector().value).toBe('en')
  expect(document.querySelector('.result-changes')?.getAttribute('lang')).toBe('en')

  await user.click(screen.getByText('Another version', { selector: 'summary' }))
  const opinion = screen.getByRole<HTMLButtonElement>('button', { name: 'Second opinion' })
  await waitFor(() => expect(opinion.disabled).toBe(false))
  await user.click(opinion)
  await screen.findByRole('heading', { name: /Version 2 of 2/ })
  await user.click(screen.getByRole('button', { name: 'Generate again' }))
  await screen.findByRole('heading', { name: /Version 3 of 3/ })
  await user.click(screen.getByRole('button', { name: 'Rewrite', exact: true }))
  await screen.findByRole('heading', { name: /Version 4 of 4/ })
  expect(calls).toEqual([
    {
      text: original,
      language: 'en',
      mode: 'strict',
      modelId: MODELS[1].id,
      correctionId: saved.id,
      forceRefresh: false,
    },
    {
      text: original,
      language: 'en',
      mode: 'strict',
      modelId: MODELS[1].id,
      correctionId: saved.id,
      forceRefresh: true,
    },
    {
      text: original,
      language: 'en',
      mode: 'gentle-rewrite',
      modelId: DEFAULT_MODEL_ID,
      correctionId: saved.id,
      forceRefresh: true,
    },
  ])
  await user.click(screen.getByRole('button', { name: 'New correction' }))
  expect(selector().value).toBe('en')
  expect(editor().value).toBe('')
  expect(document.querySelector('.result-changes')).toBeNull()
  await user.selectOptions(selector(), 'ru')
  expect(editor().value).toBe(russian.originalText)
})

it('explains a selection from the English result and discards obsolete responses after a draft edit', async () => {
  const calls: Record<string, unknown>[] = []
  let finish!: (response: Response) => void
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/correction-config') return Response.json(config)
      const body = JSON.parse(init?.body as string)
      if (url === '/api/corrections') {
        calls.push(body)
        if (calls.length === 1)
          return new Promise<Response>((resolve) => {
            finish = resolve
          })
        return Response.json(english)
      }
      if (url === '/api/explanations') {
        expect(body).toMatchObject({
          kind: 'expression',
          requestId: english.requestId,
          source: 'edited',
          correctedRange: { start: 4, end: 11 },
          value: "doesn't",
        })
        expect(body).not.toHaveProperty('language')
        return Response.json({
          selection: body,
          explanation: 'This is the contraction of does not.',
        })
      }
      throw new Error('Unexpected request to ' + url)
    }),
  )
  const user = userEvent.setup()
  renderApp()
  await user.selectOptions(selector(), 'en')
  fireEvent.change(editor(), { target: { value: original } })
  const correct = screen.getByRole<HTMLButtonElement>('button', { name: 'Correct' })
  await waitFor(() => expect(correct.disabled).toBe(false))
  await user.click(correct)
  fireEvent.change(editor(), { target: { value: 'A newer draft.' } })
  finish(Response.json(english))
  await waitFor(() => expect(selector().disabled).toBe(false))
  expect(document.querySelector('.result-changes')).toBeNull()
  expect(editor().value).toBe('A newer draft.')

  fireEvent.change(editor(), { target: { value: original } })
  await user.click(correct)
  expect(calls[1]).not.toHaveProperty('correctionId')
  await screen.findByRole('region', { name: 'Result' })
  await user.click(screen.getByRole('radio', { name: 'Text' }))
  const result = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result' })
  result.focus()
  result.setSelectionRange(4, 11)
  fireEvent.select(result)
  await user.click(screen.getByRole('button', { name: 'Explain expression' }))
  const explanation = await screen.findByText('This is the contraction of does not.')
  expect(explanation.getAttribute('lang')).toBe('en')
  expect(screen.queryByRole('button', { name: 'Speech ru-RU' })).toBeNull()
})

it('opens the dedicated translation page with English as the source on mobile', async () => {
  const translation = { scope: 'original', text: original, source: 'en', target: 'ru' }
  let translated = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/correction-config') return Response.json(config)
      if (url === '/api/translations') {
        expect(JSON.parse(init?.body as string)).toEqual(translation)
        translated = true
        return Response.json({ ...translation, text: 'Синтетический перевод.' })
      }
      throw new Error('Unexpected request to ' + url)
    }),
  )
  const user = userEvent.setup()
  renderApp(true)
  await user.selectOptions(selector(), 'en')
  fireEvent.change(editor(), { target: { value: original } })
  await user.click(screen.getByRole('button', { name: 'Translate' }))
  await waitFor(() => expect(translated).toBe(true))
  expect(await screen.findByRole('heading', { name: 'Translation', level: 1 })).toBeTruthy()
  expect(window.location.pathname).toBe('/translation')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Original' }).value).toBe(
    original,
  )
  const from = screen.getByRole<HTMLSelectElement>('combobox', { name: 'From' })
  const to = screen.getByRole<HTMLSelectElement>('combobox', { name: 'To' })
  const submit = screen.getByRole('button', { name: 'Translate', exact: true })
  expect(from.value).toBe('en')
  expect(to.value).toBe('ru')
  expect(from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(to.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const result = screen.getByRole('region', { name: 'Result' })
  const translatedText = await within(result).findByText('Синтетический перевод.')
  expect(result.contains(submit)).toBe(true)
  expect(
    submit.compareDocumentPosition(translatedText) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(within(result).getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(
    false,
  )
  await user.click(screen.getByRole('button', { name: 'Swap languages' }))
  expect(from.value).toBe('ru')
  expect(to.value).toBe('en')
  expect(editor().value).toBe('Синтетический перевод.')
  expect(within(result).getByText(original)).toBeTruthy()

  vi.stubGlobal('isSecureContext', true)
  await navigator.clipboard.writeText('Текст из буфера.')
  await user.click(screen.getByRole('button', { name: 'Paste' }))
  await waitFor(() => expect(editor().value).toBe('Текст из буфера.'))
  expect(within(result).queryByText(original)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'New text', exact: true }))
  expect(editor().value).toBe('')
  expect(from.value).toBe('ru')
  expect(to.value).toBe('en')
  expect(document.activeElement).toBe(editor())
})

it('keeps an asynchronous paste in the language where it started', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('isSecureContext', true)
  let finish!: (value: string) => void
  vi.spyOn(navigator.clipboard, 'readText').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(config)),
  )
  renderApp()
  await user.click(screen.getByRole('button', { name: 'Paste' }))
  await user.selectOptions(selector(), 'en')
  fireEvent.change(editor(), { target: { value: original } })
  finish(russian.originalText)
  expect(editor().value).toBe(original)
  await user.selectOptions(selector(), 'ru')
  await waitFor(() => expect(editor().value).toBe(russian.originalText))
})

it('clears both language workspaces and returns to the Russian default', async () => {
  const user = userEvent.setup()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(config)),
  )
  renderApp()
  fireEvent.change(editor(), { target: { value: russian.originalText } })
  await user.selectOptions(selector(), 'en')
  fireEvent.change(editor(), { target: { value: original } })
  await user.click(screen.getByRole('radio', { name: 'Rewrite' }))
  await user.click(screen.getByLabelText('Account'))
  await user.click(screen.getByRole('button', { name: 'Clear local data' }))

  expect(selector().value).toBe('ru')
  expect(editor().value).toBe('')
  await user.selectOptions(selector(), 'en')
  expect(editor().value).toBe('')
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Strict' }).checked).toBe(true)
})
