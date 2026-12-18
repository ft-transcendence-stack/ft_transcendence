import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertCircle,
  Database,
  HardDrive,
  Radio,
  RefreshCw,
  Server,
} from 'lucide-react'
import { ApiError } from '@/api/authApi'
import {
  fetchSystemHealth,
  type HealthStatus,
  type SystemHealthReport,
} from '@/api/healthApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

function HealthStatusBadge({ status }: { status: HealthStatus }) {
  const styles = {
    Healthy: {
      dot: 'bg-emerald-500',
      badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300',
    },
    Degraded: {
      dot: 'bg-amber-500',
      badge: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
    },
    Unhealthy: {
      dot: 'bg-destructive',
      badge: 'border-destructive/40 bg-destructive/10 text-destructive',
    },
    Unknown: {
      dot: 'bg-zinc-400',
      badge: 'border-zinc-300 text-zinc-500',
    },
  }[status]

  return (
    <Badge
      variant="outline"
      className={cn(
        'h-5 gap-1.5 rounded-sm px-2 font-mono text-xs font-normal',
        styles.badge,
      )}
    >
      <span className={cn('size-1.5 rounded-full', styles.dot)} aria-hidden="true" />
      <span>{status}</span>
    </Badge>
  )
}

function getServiceIcon(id: string) {
  if (id === 'postgres') return Database
  if (id === 'signalr') return Radio
  if (id === 'backup') return HardDrive
  return Server
}

function formatUtcTimestamp(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
}

const AUTO_REFRESH_INTERVAL_MS = 30_000

export function SystemHealthPage() {
  const [report, setReport] = useState<SystemHealthReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const mountedRef = useRef(true)
  const inFlightRef = useRef(false)

  const triggerHealthRefresh = useCallback(() => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setIsLoading(true)
    setError(null)

    fetchSystemHealth()
      .then((nextReport) => {
        if (!mountedRef.current) return
        setReport(nextReport)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!mountedRef.current) return
        const message =
          err instanceof ApiError ? err.message : 'Unable to fetch system health status.'
        setError(message)
      })
      .finally(() => {
        inFlightRef.current = false
        if (mountedRef.current) {
          setIsLoading(false)
        }
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    inFlightRef.current = true

    fetchSystemHealth()
      .then((nextReport) => {
        if (!mountedRef.current) return
        setReport(nextReport)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!mountedRef.current) return
        const message =
          err instanceof ApiError ? err.message : 'Unable to fetch system health status.'
        setError(message)
      })
      .finally(() => {
        inFlightRef.current = false
        if (mountedRef.current) {
          setIsLoading(false)
        }
      })

    const intervalId = window.setInterval(() => {
      triggerHealthRefresh()
    }, AUTO_REFRESH_INTERVAL_MS)

    return () => {
      mountedRef.current = false
      window.clearInterval(intervalId)
    }
  }, [triggerHealthRefresh])

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              System Health
            </h1>
            {report && <HealthStatusBadge status={report.overallStatus} />}
          </div>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Live readiness diagnostics for the ASP.NET Core API, PostgreSQL database, SignalR hubs,
            and scheduled backups.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={isLoading}
          onClick={triggerHealthRefresh}
        >
          <RefreshCw className={cn(isLoading && 'animate-spin')} />
          <span>{isLoading ? 'Checking...' : 'Refresh Status'}</span>
        </Button>
      </div>

      {/* Endpoint & Runtime Metadata Strip */}
      <div className="grid gap-3 rounded-md border border-zinc-200 bg-zinc-50/70 p-3.5 sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Health Endpoint
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            GET /api/health · /api/health/ready
          </p>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            API Version
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            {report ? `v${report.version}` : '—'}
          </p>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Environment
          </p>
          <p className="mt-1 truncate font-mono text-xs text-zinc-900 dark:text-zinc-100">
            {report ? report.environment : '—'}
          </p>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Last Checked
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            {report ? formatUtcTimestamp(report.timestampUtc) : '—'}
          </p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Health probe failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={triggerHealthRefresh}
          >
            <RefreshCw className={cn(isLoading && 'animate-spin')} />
            Retry
          </Button>
        </Alert>
      )}

      {/* Service Checks Table */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
          <span className="flex items-center gap-1.5">
            <Activity className="size-3.5" />
            Service Probes
          </span>
          <span>Latency · Status</span>
        </div>

        {isLoading && !report ? (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {Array.from({ length: 4 }).map((_, idx) => (
              <li key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-8 rounded-sm" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-64" />
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <Skeleton className="h-4 w-12" />
                  <Skeleton className="h-5 w-20" />
                </div>
              </li>
            ))}
          </ul>
        ) : report ? (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {report.checks.map((check) => {
              const Icon = getServiceIcon(check.id)
              return (
                <li
                  key={check.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-sm border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {check.name}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        {check.detail}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                    <span className="font-mono text-xs text-zinc-500">
                      {check.latencyMs !== null ? `${check.latencyMs} ms` : '—'}
                    </span>
                    <HealthStatusBadge status={check.status} />
                  </div>
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
