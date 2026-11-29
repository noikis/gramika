import { dictionaryGrammarLabel, dictionaryPartHeadingLabel } from './dictionary-grammar-label'
import { DictionaryExampleSource, type DictionaryResult } from '@gramota/contracts'
import { useLocale } from '../../i18n/use-locale'
import type { DictionaryState } from '../../hooks/use-dictionary'
import { Button } from '../ui/button'
import { DictionaryWordForm } from './DictionaryWordForm'
import { DictionaryExampleText } from './DictionaryExampleText'
import { DictionaryEntryDetails } from './DictionaryEntryDetails'
import { DictionaryPronunciationButton } from './DictionaryPronunciationButton'
import '../../styles/dictionary.css'

function DictionaryEntry({
  result,
  dictionary,
  headingLevel,
}: {
  result: DictionaryResult
  dictionary: DictionaryState
  headingLevel: 2 | 3
}) {
  const { t, locale } = useLocale()
  const labelFor = dictionaryGrammarLabel
  const Headword = headingLevel === 2 ? 'h2' : 'h3'
  const PartHeading = headingLevel === 2 ? 'h3' : 'h4'
  return (
    <section className="dictionary-entry">
      <div className="dictionary-headword">
        <Headword className="dictionary-entry-word" lang="ru">
          {result.word}
        </Headword>
        <DictionaryPronunciationButton word={result.word} dictionary={dictionary} />
      </div>
      <DictionaryWordForm
        matches={result.matches}
        query={dictionary.query}
        headword={result.word}
      />
      {result.definitions.map((entry, entryIndex) => {
        const senses = entry.senses.filter((sense) => sense.glosses.some((gloss) => gloss.trim()))
        if (!senses.length) return null
        const label = entry.pos ? labelFor(entry.pos) : null
        return (
          <div className="dictionary-definition" key={entryIndex}>
            {label && entry.pos && (
              <PartHeading className="dictionary-part-heading" lang="ru">
                {dictionaryPartHeadingLabel(entry.pos, locale)}
              </PartHeading>
            )}
            <ol>
              {senses.map((sense, senseIndex) => (
                <li key={senseIndex}>
                  {sense.tags.filter((tag) => labelFor(tag) && labelFor(tag) !== label).length >
                    0 && (
                    <p className="dictionary-sense-label" lang="ru">
                      {sense.tags
                        .map(labelFor)
                        .filter((tag) => tag && tag !== label)
                        .join(' · ')}
                    </p>
                  )}
                  {sense.glosses
                    .filter((gloss) => gloss.trim())
                    .map((gloss, glossIndex) => (
                      <p className="dictionary-verbatim" lang="ru" key={glossIndex}>
                        {gloss}
                      </p>
                    ))}
                  {sense.examples.length > 0 && (
                    <details className="dictionary-examples">
                      <summary>
                        <span>
                          {t('dictionaryExamples')} ({sense.examples.length})
                        </span>
                        <span className="expand-control" aria-hidden="true" />
                      </summary>
                      {sense.examples.map((example, exampleIndex) => (
                        <blockquote key={exampleIndex}>
                          <p className="dictionary-verbatim" lang="ru">
                            <DictionaryExampleText example={example} />
                          </p>
                          {example.citation ? (
                            <details className="dictionary-citation">
                              <summary>
                                <span>
                                  {t('dictionarySource')}{' '}
                                  {example.source === DictionaryExampleSource.enum.wiktionary
                                    ? t('dictionaryWiktionary')
                                    : t('dictionaryGenerated')}
                                </span>
                                <span className="expand-control" aria-hidden="true" />
                              </summary>
                              <p className="dictionary-verbatim">
                                {t('dictionaryCitation')}: <span lang="ru">{example.citation}</span>
                              </p>
                            </details>
                          ) : (
                            <footer className="dictionary-source">
                              {t('dictionarySource')}{' '}
                              {example.source === DictionaryExampleSource.enum.wiktionary
                                ? t('dictionaryWiktionary')
                                : t('dictionaryGenerated')}
                            </footer>
                          )}
                        </blockquote>
                      ))}
                    </details>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )
      })}
      <DictionaryEntryDetails word={result.word} dictionary={dictionary} />
    </section>
  )
}

export function DictionaryPanel({
  dictionary,
  headingLevel = 3,
}: {
  dictionary: DictionaryState
  headingLevel?: 2 | 3
}) {
  const { t } = useLocale()
  const results =
    dictionary.data?.results.filter((result) =>
      result.definitions.some((entry) =>
        entry.senses.some((sense) => sense.glosses.some((gloss) => gloss.trim())),
      ),
    ) ?? []
  return (
    <div className="dictionary-panel" aria-busy={dictionary.status === 'loading'}>
      {dictionary.query && (dictionary.status !== 'ready' || !results.length) && (
        <p className="dictionary-query">
          {t('dictionarySelected')}: <span lang="ru">{dictionary.query}</span>
        </p>
      )}
      {dictionary.status === 'idle' && <p>{t('dictionaryIdle')}</p>}
      {dictionary.status === 'loading' && <p role="status">{t('dictionaryLoading')}</p>}
      {dictionary.status === 'error' && (
        <div role="alert">
          <p>{t(dictionary.error ?? 'dictionaryFailed')}</p>
          <Button type="button" variant="secondary" onClick={() => void dictionary.retry()}>
            {t('retry')}
          </Button>
        </div>
      )}
      {dictionary.status === 'ready' && !results.length && (
        <p role="status">{t('dictionaryEmpty')}</p>
      )}
      {dictionary.status === 'ready' &&
        results.map((result, index) => (
          <DictionaryEntry
            key={index}
            result={result}
            dictionary={dictionary}
            headingLevel={headingLevel}
          />
        ))}
    </div>
  )
}
