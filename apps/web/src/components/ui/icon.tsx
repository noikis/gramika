import type { ComponentProps } from 'react'

import { materialNames, type IconName } from './icon-names'

export function Icon({ name, className, ...props }: ComponentProps<'span'> & { name: IconName }) {
  return (
    <span
      className={`material-symbols-rounded${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      {...props}
    >
      {materialNames[name]}
    </span>
  )
}
