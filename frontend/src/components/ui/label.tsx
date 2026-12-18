import type * as React from 'react'
import { cn } from '@/lib/utils'

function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn(
        'block text-xs font-medium text-zinc-700 select-none dark:text-zinc-300',
        className,
      )}
      {...props}
    />
  )
}

export { Label }
