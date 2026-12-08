import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Moon, Sun } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

function getInitialThemeIsDark(): boolean {
  if (typeof document === 'undefined') return false
  if (document.documentElement.classList.contains('dark')) return true
  if (document.documentElement.classList.contains('light')) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function AuthLayout({ children }: { children: ReactNode }) {
  const [themeIsDark, setThemeIsDark] = useState<boolean>(getInitialThemeIsDark)

  const toggleTheme = () => {
    const next = !themeIsDark
    setThemeIsDark(next)
    document.documentElement.classList.toggle('dark', next)
    document.documentElement.classList.toggle('light', !next)
  }

  return (
    <div className="flex min-h-dvh flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-sm border border-zinc-300 dark:border-zinc-700">
            <span className="size-2.5 rotate-45 border border-zinc-700 dark:border-zinc-300" />
          </span>
          <span className="text-sm font-semibold tracking-tight">OnBoardme</span>
          <Badge
            variant="outline"
            className="h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal text-zinc-500"
          >
            v1.0
          </Badge>
        </div>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggleTheme}
          aria-label={themeIsDark ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {themeIsDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">{children}</div>
      </main>

      <footer className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-4 border-t border-zinc-200 bg-white px-4 text-xs text-zinc-500 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950">
        <nav aria-label="Legal links" className="flex items-center gap-4">
          <Link to="/privacy" className="hover:text-zinc-900 dark:hover:text-zinc-100">
            Privacy Policy
          </Link>
          <Link to="/terms" className="hover:text-zinc-900 dark:hover:text-zinc-100">
            Terms of Service
          </Link>
        </nav>
        <span className="font-mono text-[11px] text-zinc-400">ONBOARDME // AUTH</span>
      </footer>
    </div>
  )
}
