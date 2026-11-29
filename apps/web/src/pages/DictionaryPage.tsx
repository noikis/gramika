import { useEffect, useRef, useState } from 'react'
import { RussianWord } from '@gramota/contracts'
import { DictionaryPanel } from '../components/dictionary/DictionaryPanel'
import { Button } from '../components/ui/button'
import { Field } from '../components/ui/field'
import { Icon } from '../components/ui/icon'
import { Input } from '../components/ui/input'
import { useDictionary } from '../hooks/use-dictionary'
import { useLocale } from '../i18n/use-locale'

export function DictionaryPage() {
  const { t } = useLocale()
  const heading = useRef<HTMLHeadingElement>(null)
  const dictionary = useDictionary()
  const [word, setWord] = useState('')
  const [invalid, setInvalid] = useState(false)
  useEffect(() => heading.current?.focus(), [])

  return (
    <div className="language-page dictionary-page">
      <h1 tabIndex={-1} ref={heading}>
        {t('dictionary')}
      </h1>
      <form
        className="dictionary-page-search"
        onSubmit={(event) => {
          event.preventDefault()
          const parsed = RussianWord.safeParse(word)
          setInvalid(!parsed.success)
          if (parsed.success) void dictionary.lookup(parsed.data)
        }}
      >
        <Field label={t('dictionaryWord')} error={invalid ? t('dictionaryWordInvalid') : undefined}>
          {(control) => (
            <Input
              {...control}
              type="search"
              value={word}
              lang="ru"
              onChange={(event) => {
                setWord(event.target.value)
                setInvalid(false)
              }}
            />
          )}
        </Field>
        <Button type="submit" disabled={!word.trim()}>
          <Icon name="search" /> {t('dictionaryLookup')}
        </Button>
      </form>
      {dictionary.status !== 'idle' && (
        <div className="language-page-panel">
          <DictionaryPanel dictionary={dictionary} headingLevel={2} />
        </div>
      )}
    </div>
  )
}
