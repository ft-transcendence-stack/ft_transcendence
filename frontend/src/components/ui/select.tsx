import type * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

function NativeSelect({
  className,
  children,
  ...props
}: React.ComponentProps<'select'>) {
  return (
    <div className="relative inline-flex items-center">
      <select
        data-slot="select"
        className={cn(
          'h-8 w-full appearance-none rounded-md border border-zinc-200 bg-white pr-7 pl-2.5 text-sm text-zinc-900 transition-colors outline-none hover:bg-zinc-50 focus-visible:border-zinc-400 focus-visible:ring-2 focus-visible:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-900 dark:focus-visible:border-zinc-600 dark:focus-visible:ring-zinc-800',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2 size-3.5 text-zinc-500"
      />
    </div>
  )
}

export { NativeSelect }
