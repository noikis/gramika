import { Icon } from '../components/ui/icon'
import { materialNames, type IconName } from '../components/ui/icon-names'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../components/ui/button'
import { IconButton } from '../components/ui/icon-button'
import { Field } from '../components/ui/field'
import { HistoryFilters } from '../components/history/HistoryFilters'
import { initialHistoryFilters } from '../components/history/history-filter-state'
import { TranslationAction } from '../components/translation/TranslationAction'
import { ComparisonExcerpt } from '../components/results/ComparisonExcerpt'
import '../styles/history.css'
import { Select } from '../components/ui/select'
import { Textarea } from '../components/ui/textarea'
import { SegmentedControl } from '../components/ui/segmented-control'
import { ReadableTextSurface } from '../components/ui/ReadableTextSurface'
import { useLocale } from '../i18n/use-locale'
import './design-system-gallery.css'

export default function DesignSystemGallery() {
  const { t } = useLocale()
  const editor = useRef<HTMLTextAreaElement>(null)
  const [sample, setSample] = useState('')
  const [filters, setFilters] = useState(initialHistoryFilters)
  const [theme, setTheme] = useState('light')
  const [draft, setDraft] = useState('Привет, мир!')
  const [mode, setMode] = useState<'text' | 'changes'>('changes')
  useEffect(() => {
    const previous = document.documentElement.dataset.theme
    document.documentElement.dataset.theme = theme
    return () => {
      if (previous) document.documentElement.dataset.theme = previous
      else delete document.documentElement.dataset.theme
    }
  }, [theme])
  return (
    <main className="design-gallery">
      <h1>Gramika design system</h1>
      <Field label="Theme">
        {(control) => (
          <Select {...control} value={theme} onChange={(event) => setTheme(event.target.value)}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        )}
      </Field>
      <section>
        <h2>Color roles</h2>
        <ul className="gallery-tokens">
          {[
            'bg',
            'surface',
            'surface-raised',
            'border',
            'line',
            'text',
            'muted',
            'accent',
            'accent-ink',
            'added',
            'added-bg',
            'removed',
            'removed-bg',
            'overlay',
          ].map((role) => (
            <li key={role}>
              <span className="gallery-swatch" style={{ background: 'var(--' + role + ')' }} />{' '}
              <code>--{role}</code>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Typography</h2>
        <p>Manrope · Interface labels and controls</p>
        <p className="gallery-writing">Spectral · Письмо начинается со слова.</p>
        <p className="gallery-brand">Грамика</p>
      </section>
      <section>
        <h2>Icons</h2>
        <ul className="gallery-tokens">
          {(Object.keys(materialNames) as IconName[]).map((name) => (
            <li key={name}>
              <Icon name={name} />
              <code>{name}</code>
            </li>
          ))}
        </ul>
      </section>
      <section className="history-page">
        <h2>History filters</h2>
        <HistoryFilters
          search={filters.search}
          filters={filters}
          activeFilters={Boolean(
            filters.model || filters.from || filters.to || filters.result !== 'all',
          )}
          onSearchChange={(search) => setFilters((current) => ({ ...current, search }))}
          onUpdate={(patch) => setFilters((current) => ({ ...current, ...patch }))}
          onReset={() => setFilters(initialHistoryFilters)}
        />
      </section>
      <section>
        <h2>Writing toolbar</h2>
        <Field
          label={t('original')}
          hint="Sample text stays in this preview."
          error={draft.trim() ? undefined : 'Enter a sample passage.'}
        >
          {(control) => (
            <Textarea
              ref={editor}
              {...control}
              className="gallery-writing"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          )}
        </Field>
        <h3>Buttons with icons</h3>
        <div className="gallery-actions">
          <Button onClick={() => setMode('changes')} disabled={!draft.trim()}>
            <Icon name="pen" /> {t('changes')}
          </Button>
          <Button variant="secondary" onClick={() => setDraft('Привет, мир!')}>
            <Icon name="reset" /> {t('reset')}
          </Button>
          <IconButton icon="plus" label={t('newText')} onClick={() => setDraft('')} />
          <TranslationAction
            scope="original"
            showLabel
            getText={() => draft}
            getSelection={() =>
              editor.current &&
              draft.slice(editor.current.selectionStart, editor.current.selectionEnd)
            }
            translation={{
              pending: false,
              translate: (_scope, text, selection) => setSample(selection || text),
            }}
          />
          <Button disabled>{t('correcting')}</Button>
        </div>
        {sample && <p role="status">Translation input: {sample}</p>}
      </section>
      <section>
        <h2>Correction marks</h2>
        <SegmentedControl
          label={t('result')}
          className="result-toggle"
          options={['text', 'changes'] as const}
          value={mode}
          onChange={setMode}
          renderLabel={(value) => t(value)}
        />
        <ReadableTextSurface className="gallery-writing" aria-label={t('result')}>
          {mode === 'changes' ? (
            <>
              Привет
              <del>
                <ComparisonExcerpt
                  text=" "
                  range={{ start: 0, end: 1 }}
                  spans={[{ start: 0, end: 1 }]}
                  empty=""
                />
              </del>
              <ins>
                <ComparisonExcerpt
                  text=","
                  range={{ start: 0, end: 1 }}
                  spans={[{ start: 0, end: 1 }]}
                  empty=""
                />
              </ins>{' '}
              мир!
            </>
          ) : (
            'Привет, мир!'
          )}
        </ReadableTextSurface>
      </section>
    </main>
  )
}
