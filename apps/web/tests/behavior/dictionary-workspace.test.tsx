import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { LocaleProvider } from '../../src/i18n/use-locale'
import { WORKSPACE_STORAGE_KEY } from '../../src/lib/workspace-storage'
import { ResultView } from '../../src/components/results/ResultView'
import type { DictionaryState } from '../../src/hooks/use-dictionary'

vi.mock('../../src/auth-client', () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: 'workspace-test' } }, isPending: false }),
    signOut: vi.fn(),
  },
}))

// Exercise the real desktop shell and application lifecycle without sheet animation or speech.
vi.mock('react-modal-sheet', () => ({
  Sheet: Object.assign(() => null, {
    Container: () => null,
    Header: () => null,
    Content: () => null,
    Backdrop: () => null,
    DragIndicator: () => null,
  }),
}))
vi.mock('../../src/components/ui/speech-button', () => ({ SpeechButton: () => null }))
vi.mock('../../src/components/settings/InstallApp', () => ({ InstallApp: () => null }))
vi.mock('../../src/components/explanations/ExplanationPanel', () => ({
  ExplanationPanel: () => null,
}))
vi.mock('../../src/components/explanations/ExpressionExplanationPanel', () => ({
  ExpressionExplanationPanel: ({ actions }: { actions?: React.ReactNode }) => <>{actions}</>,
}))

beforeEach(() => {
  window.history.replaceState({}, '', '/correction')
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() })
  vi.stubGlobal('scrollTo', vi.fn())
})
afterEach(() => vi.unstubAllGlobals())

function start(fetch: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

function selectWord() {
  const original = screen.getByPlaceholderText('Type or paste your text') as HTMLTextAreaElement
  fireEvent.change(original, { target: { value: 'слово' } })
  original.focus()
  original.setSelectionRange(0, 5)
  fireEvent.select(original)
  const action = within(original.closest('.original-editor') as HTMLElement).getByRole('button', {
    name: 'Dictionary',
  })
  fireEvent.pointerDown(action)
  fireEvent.click(action)
  return original
}

function toolPanel() {
  return document.querySelector('[data-language-tools="desktop"]') as HTMLElement
}

function openTool(name: string) {
  if (name === 'Dictionary') {
    const original = document.querySelector('#original') as HTMLTextAreaElement
    original.setSelectionRange(0, original.value.length)
    fireEvent.select(original)
  }
  fireEvent.click(
    within(document.querySelector('.original-editor') as HTMLElement).getByRole('button', { name }),
  )
}

it('mounts only the active responsive drawer and retains dictionary state across resizing', async () => {
  let isMobile = false
  const listeners = new Set<() => void>()
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return query === '(max-width: 720px)' && isMobile
      },
      addEventListener: (_event: string, listener: () => void) => {
        if (query === '(max-width: 720px)') listeners.add(listener)
      },
      removeEventListener: (_event: string, listener: () => void) => {
        listeners.delete(listener)
      },
    })),
  )
  start(
    vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(url.includes('dictionary') ? { query: 'слово', results: [] } : {}),
          ),
        ),
      ),
  )
  selectWord()
  await screen.findByText('No definitions found. Dictionary coverage may be incomplete.')
  expect(document.querySelector('[data-language-tools="desktop"]')).not.toBeNull()
  act(() => {
    isMobile = true
    listeners.forEach((listener) => listener())
  })
  expect(document.querySelector('[data-language-tools="desktop"]')).toBeNull()
  act(() => {
    isMobile = false
    listeners.forEach((listener) => listener())
  })
  expect(within(toolPanel()).getByText('слово')).toBeTruthy()
  expect(document.querySelectorAll('[data-language-tools="desktop"]')).toHaveLength(1)
})

it('looks up Original before correction, renders one tool panel and preserves the lookup during edits', async () => {
  const fetch = vi
    .fn()
    .mockImplementation((url: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify(url.includes('dictionary') ? { query: 'слово', results: [] } : {}),
        ),
      ),
    )
  start(fetch)
  const original = selectWord()
  const panel = toolPanel()
  await within(panel).findByText('No definitions found. Dictionary coverage may be incomplete.')
  expect(document.querySelectorAll('[data-language-tools="desktop"]')).toHaveLength(1)
  expect(within(panel).queryByRole('textbox')).toBeNull()
  fireEvent.change(original, { target: { value: 'другое' } })
  expect(within(toolPanel()).getByText('слово')).toBeTruthy()
  openTool('Translate')
  expect(window.location.pathname).toBe('/translation')
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Original' }).value).toBe(
    'другое',
  )
  expect(toolPanel()).toBeNull()
  fireEvent.click(
    within(document.querySelector('.app-header nav') as HTMLElement).getByRole('button', {
      name: 'Correction',
    }),
  )
  openTool('Dictionary')
  expect(
    await screen.findByText('No definitions found. Dictionary coverage may be incomplete.'),
  ).toBeTruthy()
  expect(fetch.mock.calls.filter(([url]) => String(url).includes('dictionary'))).toHaveLength(2)
  expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).not.toContain('dictionary')
})

it('opens the standalone dictionary with its own validated word search', async () => {
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/dictionary/lookup') {
      expect(JSON.parse(options?.body as string)).toEqual({ word: 'берег' })
      return Response.json({ query: 'берег', results: [] })
    }
    return Response.json({})
  })
  start(fetch)
  fireEvent.click(
    within(document.querySelector('.app-header nav') as HTMLElement).getByRole('button', {
      name: 'Dictionary',
    }),
  )
  expect(window.location.pathname).toBe('/dictionary')
  const word = screen.getByRole('searchbox', { name: 'Russian word' })
  const lookup = screen.getByRole('button', { name: 'Look up' })
  fireEvent.change(word, { target: { value: 'two words' } })
  fireEvent.click(lookup)
  expect(screen.getByRole('alert').textContent).toContain('Enter one Russian word')
  fireEvent.change(word, { target: { value: 'берег' } })
  fireEvent.click(lookup)
  await screen.findByText('No definitions found. Dictionary coverage may be incomplete.')
  expect(fetch.mock.calls.filter(([url]) => url === '/api/dictionary/lookup')).toHaveLength(1)
  expect(toolPanel()).toBeNull()
})

it.each(['text', 'changes'] as const)(
  'looks up a selected word from the %s result surface',
  (view) => {
    const lookup = vi.fn()
    const dictionary: DictionaryState = {
      details: {},
      loadDetails: vi.fn(),
      query: '',
      status: 'idle',
      data: null,
      error: null,
      lookup,
      clear: vi.fn(),
      retry: vi.fn(),
    }
    render(
      <LocaleProvider>
        <ResultView
          compact
          result={{
            originalText: 'старый',
            language: 'ru',
            correctedText: 'новый',
            requestId: 'test',
            mode: 'strict',
          }}
          view={view}
          onViewChange={vi.fn()}
          labelId="result"
          dictionary={dictionary}
        />
      </LocaleProvider>,
    )
    if (view === 'text') {
      const input = screen.getByRole('textbox') as HTMLTextAreaElement
      input.focus()
      input.setSelectionRange(0, 5)
      fireEvent.select(input)
    } else {
      const surface = screen.getByRole('region')
      const range = document.createRange()
      range.selectNodeContents(surface)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
      // Touch handles update selection without a mouseup on the result.
      fireEvent(document, new Event('selectionchange'))
    }
    const action = screen.getAllByRole('button', { name: 'Dictionary' })[0]
    action.focus()
    if (view === 'changes') {
      window.getSelection()!.removeAllRanges()
      fireEvent(document, new Event('selectionchange'))
    }
    fireEvent.keyDown(action, { key: 'Enter' })
    fireEvent.click(action)
    expect(lookup).toHaveBeenCalledWith('новый')
  },
)

it.each(['new', 'clear'])(
  'allows %s during an active lookup and ignores its eventual response',
  async (operation) => {
    let finish!: (response: Response) => void
    let signal!: AbortSignal
    const fetch = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      if (!url.includes('dictionary')) return Promise.resolve(new Response('{}'))
      signal = options!.signal as AbortSignal
      return new Promise<Response>((resolve) => {
        finish = resolve
      })
    })
    start(fetch)
    const original = selectWord()
    expect(screen.getByText('Looking up definitions…')).toBeTruthy()
    if (operation === 'new') fireEvent.click(screen.getByRole('button', { name: 'New correction' }))
    else {
      fireEvent.click(screen.getByLabelText('Account'))
      fireEvent.click(screen.getByRole('button', { name: 'Clear local data' }))
    }
    expect(signal.aborted).toBe(true)
    expect(original.value).toBe('')
    await act(async () => finish(new Response(JSON.stringify({ query: 'слово', results: [] }))))
    expect(document.querySelector('[data-language-tools="desktop"]')).toBeNull()
    expect(
      screen.queryByText('No definitions found. Dictionary coverage may be incomplete.'),
    ).toBeNull()
  },
)
