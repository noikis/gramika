import { useId, type ReactNode } from 'react'

type Props<T extends string> = {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  renderLabel: (value: T) => ReactNode
  disabled?: boolean
  className?: string
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  renderLabel,
  disabled,
  className = 'mode-switch',
}: Props<T>) {
  const name = useId()
  return (
    <fieldset className={className}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            disabled={disabled}
            onChange={() => onChange(option)}
          />
          {renderLabel(option)}
        </label>
      ))}
    </fieldset>
  )
}
