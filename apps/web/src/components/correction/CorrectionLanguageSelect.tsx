import { CorrectionLanguage } from '@gramota/contracts'
import { useLocale } from '../../i18n/use-locale'
import { Field } from '../ui/field'
import { Select } from '../ui/select'

export function CorrectionLanguageSelect({
  language,
  pending,
  onChange,
}: {
  language: CorrectionLanguage
  pending: boolean
  onChange: (value: string) => void
}) {
  const { t } = useLocale()
  return (
    <Field label={t('correctionLanguage')} hideLabel className="ui-field correction-language-field">
      {(control) => (
        <Select
          {...control}
          value={language}
          disabled={pending}
          onChange={(event) => {
            if (event.target.value !== language) onChange(event.target.value)
          }}
        >
          {CorrectionLanguage.options.map((value) => (
            <option key={value} value={value}>
              {t(value === 'ru' ? 'russian' : 'english')}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}
