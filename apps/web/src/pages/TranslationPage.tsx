import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TranslationSource, TranslationTarget } from '@gramota/contracts'
import { Button } from '../components/ui/button'
import { EditorTextActions } from '../components/ui/editor-text-actions'
import { Field } from '../components/ui/field'
import { Icon } from '../components/ui/icon'
import { IconButton } from '../components/ui/icon-button'
import { Select } from '../components/ui/select'
import { Textarea } from '../components/ui/textarea'
import { ReadableTextSurface } from '../components/ui/ReadableTextSurface'
import { useClipboardPaste } from '../hooks/use-clipboard-paste'
import type { useTranslation } from '../hooks/use-translation'
import { useLocale } from '../i18n/use-locale'
import { writeClipboardText } from '../lib/clipboard'
import { notify } from '../lib/notifications'

export function TranslationPage({
  translation,
}: {
  translation: ReturnType<typeof useTranslation>
}) {
  const { t, message } = useLocale()
  const heading = useRef<HTMLHeadingElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { paste, pending: pasting, invalidate } = useClipboardPaste(
    input,
    translation.updateSourceText,
  )
  const [copying, setCopying] = useState(false)
  useEffect(() => heading.current?.focus(), [])
  const sourceText = translation.saved?.sourceText ?? ''
  const translatedText = translation.saved?.translatedText ?? ''
  useLayoutEffect(() => invalidate, [invalidate, sourceText, translation.source, translation.target])
  const languageOptions = (
    <>
      <option value="ru">{t('russian')}</option>
      <option value="en">{t('english')}</option>
      <option value="fr">{t('french')}</option>
    </>
  )

  async function copy() {
    if (!translatedText || copying) return
    setCopying(true)
    try {
      const result = await writeClipboardText(translatedText)
      notify(message(result.messageKey), result.success)
    } finally {
      setCopying(false)
    }
  }

  function editSource(value: string) {
    invalidate()
    translation.updateSourceText(value)
  }

  return (
    <div className="language-page">
      <h1 tabIndex={-1} ref={heading}>
        {t('translation')}
      </h1>
      <form
        className="translation-page-workspace"
        aria-label={t('translation')}
        onSubmit={(event) => {
          event.preventDefault()
          translation.translate(translation.saved?.scope ?? 'original', sourceText)
        }}
      >
        <section className="language-page-panel translation-page-pane" aria-label={t('original')}>
          <header className="translation-page-header">
            <div className="translation-page-controls translation-page-languages">
              <Field label={t('translationFrom')} hideLabel>
                {(control) => (
                  <Select
                    {...control}
                    value={translation.source}
                    onChange={(event) =>
                      translation.setSource(TranslationSource.parse(event.target.value))
                    }
                  >
                    {languageOptions}
                  </Select>
                )}
              </Field>
              <IconButton
                className="translation-page-swap"
                icon="swap"
                label={t('translationSwap')}
                onClick={() => translation.setSource(translation.target)}
              />
              <Field label={t('translationTo')} hideLabel>
                {(control) => (
                  <Select
                    {...control}
                    value={translation.target}
                    onChange={(event) =>
                      translation.setTarget(TranslationTarget.parse(event.target.value))
                    }
                  >
                    {languageOptions}
                  </Select>
                )}
              </Field>
            </div>
          </header>
          <Textarea
            className="editor-input translation-page-text"
            ref={input}
            value={sourceText}
            onChange={(event) => editSource(event.target.value)}
            lang={translation.source}
            aria-label={t('original')}
            placeholder={t('typeOrPaste')}
          />
          <div className="translation-page-source-actions">
            <EditorTextActions
              onPaste={paste}
              pasting={pasting}
              newDisabled={!sourceText && !pasting}
              onNew={() => {
                editSource('')
                input.current?.focus()
              }}
            />
          </div>
        </section>
        <section className="language-page-panel translation-page-pane" aria-label={t('result')}>
          <header className="translation-page-header">
            <div className="translation-page-controls translation-page-submit">
              <Button type="submit" disabled={translation.pending || !sourceText.trim()}>
                <Icon name="translate" />
                {translation.pending
                  ? t('translating')
                  : translation.error
                    ? t('retry')
                    : t('translate')}
              </Button>
              <p className="sr-only" role="status">
                {translation.pending ? t('translating') : ''}
              </p>
            </div>
          </header>
          {translation.error && (
            <p className="translation-page-error" role="alert">
              {translation.error}
            </p>
          )}
          <ReadableTextSurface
            className="translation-page-result"
            tabIndex={translatedText ? 0 : -1}
            lang={translatedText ? translation.target : undefined}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                event.preventDefault()
                document.getSelection()?.selectAllChildren(event.currentTarget)
              }
            }}
          >
            {translatedText || (
              <span className="translation-page-placeholder">
                {translation.pending ? t('translating') : t('noTranslation')}
              </span>
            )}
          </ReadableTextSurface>
          {translatedText && (
            <Button
              className="translation-page-copy"
              type="button"
              variant="secondary"
              disabled={translation.pending || copying}
              onClick={() => void copy()}
            >
              <Icon name="copy" /> {copying ? t('copying') : t('copy')}
            </Button>
          )}
        </section>
      </form>
    </div>
  )
}
