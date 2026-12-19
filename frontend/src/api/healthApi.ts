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

interface HealthPayload {
  status?: string
  timestamp?: string
  version?: string
  environment?: string
}

async function check(path: string) {
  const started = performance.now()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  const payload = response.ok ? (await response.json()) as HealthPayload | null : null
  return { status: response.status, ok: response.ok, payload, latencyMs: Math.round(performance.now() - started) }
}

export async function fetchSystemHealth(): Promise<SystemHealthReport> {
  const [live, ready] = await Promise.allSettled([check('/api/health'), check('/api/health/ready')])
  if (live.status === 'rejected' || !live.value.ok) {
    throw new ApiError('The API liveness endpoint is unavailable.', live.status === 'fulfilled' ? live.value.status : 0)
  }
  const payload = live.value.payload
  if (payload?.status !== 'Healthy') throw new ApiError('Unexpected API liveness response.', live.value.status)
  const checkedAtUtc = payload.timestamp ?? new Date().toISOString()
  const readyResponse = ready.status === 'fulfilled' ? ready.value : null
  const dbStatus = readyResponse?.ok && readyResponse.payload?.status === 'Healthy' ? 'Healthy'
    : readyResponse?.status === 503 ? 'Unhealthy' : 'Unknown'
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
