import type { ComponentProps } from 'react'
import { Button } from './button'
import { Icon } from './icon'

type Props = Omit<ComponentProps<typeof Button>, 'children' | 'asChild' | 'aria-label'> & {
  icon: ComponentProps<typeof Icon>['name']
  label: string
}

export function IconButton({ icon, label, ...props }: Props) {
  return (
    <Button type="button" variant="ghost" title={label} {...props} aria-label={label}>
      <Icon name={icon} />
    </Button>
  )
}
