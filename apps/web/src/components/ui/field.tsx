import { useId, type ReactNode } from 'react'

type FieldControl = {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

type FieldProps = {
  label: string
  hint?: string
  error?: string
  hideLabel?: boolean
  className?: string
  children: (control: FieldControl) => ReactNode
}

export function Field({
  label,
  hint,
  error,
  hideLabel,
  className = 'ui-field',
  children,
}: FieldProps) {
  const id = useId()
  const descriptions = [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ')
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      {children({
        id,
        'aria-describedby': descriptions || undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {hint && <small id={id + '-hint'}>{hint}</small>}
      {error && (
        <small id={id + '-error'} role="alert">
          {error}
        </small>
      )}
    </div>
  )
}
