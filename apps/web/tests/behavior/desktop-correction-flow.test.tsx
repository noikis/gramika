import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { CorrectionPage } from '../../src/pages/CorrectionPage'
import { useDraft } from '../../src/hooks/use-draft'
import { useWritingSession } from '../../src/hooks/use-writing-session'
import { useServiceConfig } from '../../src/hooks/use-service-config'
import { useTranslation } from '../../src/hooks/use-translation'
import { useDictionary } from '../../src/hooks/use-dictionary'
import { LocaleProvider } from '../../src/i18n/use-locale'
import { correctionResult } from '../unit/fixtures'
import type { CorrectionWorkspaceState } from '../../src/lib/workspace-storage'

vi.mock('../../src/components/ui/speech-button', () => ({ SpeechButton: () => null }))

const original = 'Привет мир'
const strict = correctionResult({ originalText: original, correctedText: 'Привет, мир' })
const rewrite = correctionResult({
  originalText: original,
  correctedText: 'Здравствуй, мир!',
  mode: 'gentle-rewrite',
  requestId: '00000000-0000-4000-8000-000000000003',
})
const config = {
  modelId: strict.modelId,
  models: [{ id: strict.modelId, name: 'Gemma 4' }],
  maxInputCharacters: 5000,
  timeoutMs: 60000,
  available: true,
}

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() })
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
})

function Harness({ initial }: { initial?: CorrectionWorkspaceState }) {
  const draft = useDraft(original)
  const config = useServiceConfig()
  const session = useWritingSession(
    config,
    initial?.language ?? 'ru',
    draft.text,
    draft.revision,
    initial,
  )
  const translation = useTranslation(null, 'en')
  const dictionary = useDictionary(() => translation.tools.open('dictionary'))
  return (
    <CorrectionPage
      draft={draft}
      correction={{
        ...session,
        selectLanguage: () => null,
        translation,
        dictionary,
        tools: translation.tools,
      }}
      onNew={() => {
        session.reset()
        draft.edit('')
      }}
      isBusy={false}
    />
  )
}

function start(
  results = [strict],
  responder?: (url: string, options?: RequestInit) => Promise<Response>,
) {
  const fetch = vi.fn((url: string, options?: RequestInit) => {
    if (url.includes('correction-config')) return Promise.resolve(Response.json(config))
    return (
      responder?.(url, options) ?? Promise.resolve(Response.json({ query: 'мир', results: [] }))
    )
  })
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LocaleProvider>
        <Harness
          initial={{
            language: 'ru',
            mode: 'strict',
            activeRequestId: results.at(-1)?.requestId ?? null,
            results: results.map((result) => ({ result, view: 'changes' })),
            isRequestPending: false,
          }}
        />
      </LocaleProvider>
    </QueryClientProvider>,
  )
  return fetch
}

it('browses and copies variants across modes, keeping their individual text views', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  start([strict, rewrite])
  expect(screen.getByRole('heading', { name: /Version 2 of 2/ }).textContent).toContain('Rewrite')
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(rewrite.correctedText))
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByRole('heading', { name: /Version 1 of 2/ }).textContent).toContain('Strict')
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(strict.correctedText))
  expect(screen.getByRole('button', { name: 'Second opinion' })).toBeInstanceOf(HTMLButtonElement)
  expect(screen.getByRole('button', { name: 'Generate again' })).toBeInstanceOf(HTMLButtonElement)
})

it('requests Rewrite through More variant and retains the existing result while pending', async () => {
  let finish!: (response: Response) => void
  const fetch = start(
    [strict],
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await waitFor(() => expect(screen.getByRole('button', { name: 'Correct' }).disabled).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: /Rewrite.*Suggest/ }))
  expect(document.querySelector('.desktop-flow-result')?.textContent).toContain(
    strict.correctedText,
  )
  expect(screen.getByRole('button', { name: /Rewrite.*Suggest/ }).disabled).toBe(true)
  const call = fetch.mock.calls.find(([url]) => url === '/api/corrections')!
  expect(JSON.parse(call[1]!.body as string)).toMatchObject({
    mode: 'gentle-rewrite',
    forceRefresh: true,
    modelId: strict.modelId,
    correctionId: strict.correctionId,
  })
  finish(Response.json(rewrite))
  await screen.findByRole('heading', { name: /Version 2 of 2/ })
  expect(document.querySelector('.desktop-flow-result')?.textContent).toContain(
    rewrite.correctedText,
  )
})

it('opens word actions without explanation requests and generates only after Explain', async () => {
  const fetch = start([strict], async (url, options) => {
    if (url.endsWith('/lookup')) return Response.json({ result: null })
    const selection = JSON.parse(options!.body as string)
    return Response.json({ selection, explanation: 'A comma separates the greeting.' })
  })
  fireEvent.click(document.querySelector('.desktop-flow-result [data-change]')!)
  expect(document.querySelector('.desktop-correction-sidebar')).toBeNull()
  const popover = document.querySelector('.mobile-context-popover') as HTMLElement
  expect(popover).toBeTruthy()
  expect(fetch.mock.calls.filter(([url]) => url.includes('explanations'))).toHaveLength(0)
  fireEvent.click(within(popover).getByRole('button', { name: 'Explain' }))
  await screen.findByText('A comma separates the greeting.')
  expect(fetch.mock.calls.filter(([url]) => url === '/api/explanations')).toHaveLength(1)
})

it('shows corrections inline and keeps the readable result after a variant failure', async () => {
  start([strict], async () =>
    Response.json(
      {
        error: { code: 'UPSTREAM_ERROR', message: 'Unavailable' },
        correctionId: strict.correctionId,
        requestId: strict.requestId,
      },
      { status: 502 },
    ),
  )
  await waitFor(() => expect(screen.getByRole('button', { name: 'Correct' }).disabled).toBe(false))
  expect(screen.queryByRole('button', { name: /Corrections \(1\)/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Another version' })).toBeNull()
  expect(document.querySelector('.desktop-corrections-list')?.textContent).toContain('Explain')
  fireEvent.click(screen.getByRole('button', { name: /Strict.*Fix/ }))
  await screen.findByRole('alert')
  expect(document.querySelector('.desktop-flow-result')?.textContent).toContain(
    strict.correctedText,
  )
  expect(screen.getByRole('button', { name: /Strict.*Fix/ }).disabled).toBe(false)
})

it('shows the initial editing flow and the no-changes state', () => {
  start([correctionResult({ originalText: original, correctedText: original })])
  expect(
    within(document.querySelector('.desktop-corrections-section') as HTMLElement).getByText(
      'No changes.',
    ),
  ).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'New correction' }))
  expect(screen.queryByRole('button', { name: 'Another version' })).toBeNull()
  expect(document.querySelector('.desktop-version-section')).toBeNull()
  expect(screen.getByRole('button', { name: 'Correct' })).toBeTruthy()
})

it('opens original word actions without a request and preserves the selected translation source', async () => {
  const fetch = start([strict], async (url, options) => {
    const body = JSON.parse(options!.body as string)
    if (url.includes('dictionary')) return Response.json({ query: body.word, results: [] })
    return Response.json({ ...body, text: 'Hello' })
  })
  const input = document.querySelector('#original') as HTMLTextAreaElement
  input.setSelectionRange(0, 6)
  fireEvent.mouseUp(input)
  expect(document.querySelector('.desktop-correction-sidebar')).toBeNull()
  const popover = document.querySelector('.mobile-context-popover') as HTMLElement
  expect(
    fetch.mock.calls.filter(([url]) => url.includes('dictionary') || url.includes('translations')),
  ).toHaveLength(0)
  fireEvent.click(within(popover).getByRole('button', { name: 'Dictionary' }))
  await screen.findByText('No definitions found. Dictionary coverage may be incomplete.')
  expect(fetch.mock.calls.find(([url]) => url.includes('dictionary'))?.[1]?.body).toBe(
    JSON.stringify({ word: 'Привет' }),
  )
  fireEvent.mouseUp(input)
  fireEvent.click(
    within(document.querySelector('.mobile-context-popover') as HTMLElement).getByRole('button', {
      name: 'Translate',
    }),
  )
  await waitFor(() =>
    expect(fetch.mock.calls.some(([url]) => url.includes('translations'))).toBe(true),
  )
  expect(
    JSON.parse(fetch.mock.calls.find(([url]) => url.includes('translations'))![1]!.body as string),
  ).toMatchObject({ text: 'Привет', scope: 'original' })
})

it.each(['text', 'changes'] as const)(
  'offers translation for a phrase in %s mode without opening a panel until chosen',
  async (view) => {
    const fetch = start([strict], async (_url, options) => {
      const body = JSON.parse(options!.body as string)
      return Response.json({ ...body, text: 'Hello world' })
    })
    if (view === 'text') {
      fireEvent.click(screen.getByLabelText('Text'))
      const input = screen.getByRole('textbox', { name: 'Result' }) as HTMLTextAreaElement
      input.setSelectionRange(0, input.value.length)
      fireEvent.pointerUp(input)
    } else {
      const surface = document.querySelector('.desktop-flow-result .result-changes')!
      const range = document.createRange()
      range.selectNodeContents(surface)
      range.getBoundingClientRect = () => new DOMRect(100, 100, 200, 24)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      fireEvent.mouseUp(surface)
    }
    const tooltip = document.querySelector('.mobile-context-popover') as HTMLElement
    expect(tooltip).toBeTruthy()
    expect(within(tooltip).queryByRole('button', { name: 'Dictionary' })).toBeNull()
    expect(document.querySelector('.desktop-correction-sidebar')).toBeNull()
    fireEvent.click(within(tooltip).getByRole('button', { name: 'Translate' }))
    await waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url === '/api/translations')).toBe(true),
    )
    expect(document.querySelector('.desktop-correction-sidebar')?.getAttribute('aria-label')).toBe(
      'Translation',
    )
    expect(
      document.querySelector('.desktop-correction-sidebar .desktop-variant-choices'),
    ).toBeNull()
    expect(
      document.querySelector('.desktop-correction-sidebar .desktop-corrections-list'),
    ).toBeNull()
  },
)
