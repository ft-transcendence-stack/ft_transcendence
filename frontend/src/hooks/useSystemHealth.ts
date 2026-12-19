import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/authApi'
import { fetchSystemHealth, type HealthStatus, type SystemHealthReport } from '@/api/healthApi'

const AUTO_REFRESH_INTERVAL_MS = 30_000

export function useSystemHealth() {
  const [result, setResult] = useState<{ report: SystemHealthReport | null; error: string | null }>({
    report: null,
    error: null,
  })
  const [isLoading, setIsLoading] = useState(true)
  const mounted = useRef(false)
  const inFlight = useRef(false)

  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setIsLoading(true)
    try {
      const report = await fetchSystemHealth()
      if (mounted.current) setResult({ report, error: null })
    } catch (error) {
      if (mounted.current) {
        setResult({
          report: null,
          error: error instanceof ApiError ? error.message : 'Unable to fetch system health status.',
        })
      }
    } finally {
      inFlight.current = false
      if (mounted.current) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    queueMicrotask(() => {
      if (mounted.current) void refresh()
    })
    const interval = window.setInterval(refresh, AUTO_REFRESH_INTERVAL_MS)
    return () => {
      mounted.current = false
      window.clearInterval(interval)
    }
  }, [refresh])

  const status: HealthStatus = result.report?.overallStatus ?? (result.error ? 'Unhealthy' : 'Unknown')
  return { ...result, status, isLoading, refresh }
}
