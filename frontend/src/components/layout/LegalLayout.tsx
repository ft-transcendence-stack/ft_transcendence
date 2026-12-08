import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, ChevronRight, FileText, Moon, Sun } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/context/useAuth'
import { cn } from '@/lib/utils'

export interface LegalSectionLink {
  id: string
  label: string
}

interface LegalLayoutProps {
  title: string
  subtitle: string
  docCode: string
  effectiveDate: string
  version: string
  sections: LegalSectionLink[]
  children: ReactNode
}

function getInitialThemeIsDark(): boolean {
  if (typeof document === 'undefined') return false
  if (document.documentElement.classList.contains('dark')) return true
  if (document.documentElement.classList.contains('light')) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function LegalLayout({
  title,
  subtitle,
  docCode,
  effectiveDate,
  version,
  sections,
  children,
}: LegalLayoutProps) {
  const { isAuthenticated } = useAuth()
  const location = useLocation()
  const [themeIsDark, setThemeIsDark] = useState<boolean>(getInitialThemeIsDark)

  const backTarget = isAuthenticated ? '/articles' : '/login'
  const backLabel = isAuthenticated ? 'Back to workspace' : 'Back to sign in'

  const toggleTheme = () => {
    const next = !themeIsDark
    setThemeIsDark(next)
    document.documentElement.classList.toggle('dark', next)
    document.documentElement.classList.toggle('light', !next)
  }

  return (
    <div className="flex min-h-dvh flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to={backTarget}
            className="flex items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-zinc-300 dark:border-zinc-700">
              <span className="size-2.5 rotate-45 border border-zinc-700 dark:border-zinc-300" />
            </span>
            <span className="text-sm font-semibold tracking-tight">OnBoardme</span>
          </Link>
          <span className="hidden text-zinc-300 sm:inline dark:text-zinc-700">/</span>
          <span className="hidden truncate text-xs text-zinc-500 sm:inline">Legal</span>
        </div>

        <div className="flex items-center gap-2">
          <nav aria-label="Legal documents" className="hidden items-center gap-1 sm:flex">
            <Link
              to="/privacy"
              aria-current={location.pathname === '/privacy' ? 'page' : undefined}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs transition-colors',
                location.pathname === '/privacy'
                  ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
              )}
            >
              Privacy Policy
            </Link>
            <Link
              to="/terms"
              aria-current={location.pathname === '/terms' ? 'page' : undefined}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs transition-colors',
                location.pathname === '/terms'
                  ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
              )}
            >
              Terms of Service
            </Link>
          </nav>

          <Button variant="outline" size="sm" asChild>
            <Link to={backTarget}>
              <ArrowLeft />
              <span>{backLabel}</span>
            </Link>
          </Button>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleTheme}
            aria-label={themeIsDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {themeIsDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <article>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5">
              <FileText className="size-3.5" /> Legal
            </span>
            <ChevronRight className="size-3" />
            <span>{title}</span>
            <Badge
              variant="secondary"
              className="ml-1 rounded-sm px-1.5 font-mono text-[10px] font-normal"
            >
              {docCode}
            </Badge>
          </div>

          <header className="mt-4 border-b border-zinc-200 pb-5 dark:border-zinc-800">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
              {subtitle}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[11px] text-zinc-500">
              <span>Effective: {effectiveDate}</span>
              <span>Version: {version}</span>
              <span>Scope: OnBoardme Platform</span>
            </div>
          </header>

          <div className="grid gap-10 pt-6 lg:grid-cols-[minmax(0,1fr)_190px]">
            <div className="min-w-0 max-w-3xl space-y-6">{children}</div>

            <aside className="hidden lg:block">
              <div className="sticky top-20">
                <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  On this page
                </p>
                <nav
                  aria-label="On this page"
                  className="mt-3 flex flex-col gap-2 border-l border-zinc-200 pl-3 text-xs dark:border-zinc-800"
                >
                  {sections.map((section) => (
                    <a
                      key={section.id}
                      href={`#${section.id}`}
                      className="text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                    >
                      {section.label}
                    </a>
                  ))}
                </nav>
              </div>
            </aside>
          </div>
        </article>
      </main>

      <footer className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-4 border-t border-zinc-200 px-4 text-xs text-zinc-500 sm:px-6 dark:border-zinc-800">
        <div className="flex items-center gap-4">
          <Link to="/privacy" className="hover:text-zinc-900 dark:hover:text-zinc-100">
            Privacy Policy
          </Link>
          <Link to="/terms" className="hover:text-zinc-900 dark:hover:text-zinc-100">
            Terms of Service
          </Link>
          <Link to={backTarget} className="hover:text-zinc-900 dark:hover:text-zinc-100">
            {backLabel}
          </Link>
        </div>
        <span className="font-mono text-[11px] text-zinc-400">ONBOARDME // {docCode}</span>
      </footer>
    </div>
  )
}
