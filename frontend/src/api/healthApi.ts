import { ApiError } from '@/api/authApi'
import { API_BASE_URL } from '@/api/config'

export type HealthStatus = 'Healthy' | 'Degraded' | 'Unhealthy' | 'Unknown'

export interface ServiceHealthCheck {
  id: string
  name: string
  status: HealthStatus
  latencyMs: number | null
  detail: string
  checkedAtUtc: string
}

export interface SystemHealthReport {
  overallStatus: HealthStatus
  version: string
  environment: string
  timestampUtc: string
  source: 'live'
  checks: ServiceHealthCheck[]
}

let inFlight: Promise<SystemHealthReport> | null = null

async function check(path: string) {
  const started = performance.now()
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: { Accept: 'application/json' }, cache: 'no-store' })
  return { response, latencyMs: Math.round(performance.now() - started) }
}

async function executeHealthCheck(): Promise<SystemHealthReport> {
  const [live, ready] = await Promise.allSettled([check('/api/health'), check('/api/health/ready')])
  if (live.status === 'rejected' || !live.value.response.ok) {
    throw new ApiError('The API liveness endpoint is unavailable.', live.status === 'fulfilled' ? live.value.response.status : 0)
  }
  const payload = (await live.value.response.json()) as { status?: string; timestamp?: string; version?: string; environment?: string }
  if (payload.status !== 'Healthy') throw new ApiError('Unexpected API liveness response.', live.value.response.status)
  const checkedAtUtc = payload.timestamp ?? new Date().toISOString()
  const readyResponse = ready.status === 'fulfilled' ? ready.value : null
  const dbStatus = readyResponse?.response.status === 200 ? 'Healthy'
    : readyResponse?.response.status === 503 ? 'Unhealthy' : 'Unknown'
  return {
    overallStatus: dbStatus === 'Healthy' ? 'Healthy' : 'Degraded',
    version: payload.version ?? 'Unknown',
    environment: payload.environment ?? 'Unknown',
    timestampUtc: checkedAtUtc,
    source: 'live',
    checks: [
      { id: 'api', name: 'API Server', status: 'Healthy', latencyMs: live.value.latencyMs, checkedAtUtc,
        detail: 'The API process responded to its liveness check.' },
      { id: 'postgres', name: 'PostgreSQL Database', status: dbStatus, latencyMs: readyResponse?.latencyMs ?? null, checkedAtUtc,
        detail: dbStatus === 'Healthy' ? 'PostgreSQL passed the API readiness check.'
          : dbStatus === 'Unhealthy' ? 'The API cannot connect to PostgreSQL.' : 'Unable to verify database readiness.' },
      { id: 'signalr', name: 'SignalR Hubs', status: 'Unknown', latencyMs: null, checkedAtUtc,
        detail: 'Not measured by the health endpoints.' },
      { id: 'backup', name: 'Last Automated Backup', status: 'Unknown', latencyMs: null, checkedAtUtc,
        detail: 'No backup verification is exposed by the API.' },
    ],
  }
}

export function fetchSystemHealth(): Promise<SystemHealthReport> {
  inFlight ??= executeHealthCheck().finally(() => { inFlight = null })
  return inFlight
}
