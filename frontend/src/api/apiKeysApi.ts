import { ApiError, getStoredToken } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API } from '@/api/config'

export interface ApiKeyDto {
  id: number
  name: string
  keyPrefix: string
  isActive: boolean
  rateLimitPerMinute: number
  createdAtUtc: string
  lastUsedAtUtc: string | null
}

export interface CreateApiKeyRequestDto {
  name: string
  rateLimitPerMinute: number
}

export interface CreateApiKeyResponseDto {
  apiKey: ApiKeyDto
  plainTextKey: string
}

type BackendApiKey = Omit<ApiKeyDto, 'keyPrefix' | 'lastUsedAtUtc'> & {
  keyPrefix?: string
  lastUsedAtUtc?: string | null
}

function normalizeKey(key: BackendApiKey): ApiKeyDto {
  return { ...key, keyPrefix: key.keyPrefix ?? `Key #${key.id}`, lastUsedAtUtc: key.lastUsedAtUtc ?? null }
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

let nextMockKeyId = 500
let mockKeysStore: ApiKeyDto[] = [
  {
    id: 401,
    name: 'CI Documentation Sync',
    keyPrefix: 'obm_live_7f3a...9c12',
    isActive: true,
    rateLimitPerMinute: 60,
    createdAtUtc: hoursAgo(240),
    lastUsedAtUtc: hoursAgo(0.5),
  },
  {
    id: 402,
    name: 'CLI Onboarding Bot',
    keyPrefix: 'obm_live_4b91...2e08',
    isActive: true,
    rateLimitPerMinute: 60,
    createdAtUtc: hoursAgo(96),
    lastUsedAtUtc: hoursAgo(7),
  },
  {
    id: 403,
    name: 'Legacy Staging Scraper',
    keyPrefix: 'obm_live_10de...88ab',
    isActive: false,
    rateLimitPerMinute: 30,
    createdAtUtc: hoursAgo(620),
    lastUsedAtUtc: hoursAgo(310),
  },
]

function getHeaders(withJson = false): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (withJson) {
    headers['Content-Type'] = 'application/json'
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

function shouldFallbackInDev(response: Response): boolean {
  if (!USE_MOCK_API) return false
  const contentType = response.headers.get('content-type') ?? ''
  if (response.status === 404 || response.status === 405) return true
  if (response.status >= 500 && !contentType.includes('application/json')) return true
  return false
}

function generateMockSecret(): { plainTextKey: string; keyPrefix: string } {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const randomBytes = new Uint8Array(32)
  window.crypto.getRandomValues(randomBytes)
  const tokenBody = Array.from(randomBytes, (b) => alphabet[b % alphabet.length]).join('')
  const plainTextKey = `obm_live_${tokenBody}`
  const keyPrefix = `${plainTextKey.slice(0, 13)}...${plainTextKey.slice(-4)}`
  return { plainTextKey, keyPrefix }
}

export async function fetchApiKeys(signal?: AbortSignal): Promise<ApiKeyDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/api-keys`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return mockKeysStore.map((item) => ({ ...item }))
    throw new ApiError('Unable to reach the API keys service.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return mockKeysStore.map((item) => ({ ...item }))
    throw new ApiError(`Failed to load API keys (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return mockKeysStore.map((item) => ({ ...item }))
    throw new ApiError('Unexpected response format from API keys service.', response.status)
  }
  return ((await response.json()) as BackendApiKey[]).map(normalizeKey)
}

export async function createApiKey(
  dto: CreateApiKeyRequestDto,
): Promise<CreateApiKeyResponseDto> {
  const createLocalMock = (): CreateApiKeyResponseDto => {
    const { plainTextKey, keyPrefix } = generateMockSecret()
    const apiKey: ApiKeyDto = {
      id: ++nextMockKeyId,
      name: dto.name.trim(),
      keyPrefix,
      isActive: true,
      rateLimitPerMinute: dto.rateLimitPerMinute,
      createdAtUtc: new Date().toISOString(),
      lastUsedAtUtc: null,
    }
    mockKeysStore = [apiKey, ...mockKeysStore]
    return { apiKey, plainTextKey }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/api-keys`, {
      method: 'POST',
      headers: getHeaders(true),
      body: JSON.stringify({
        name: dto.name.trim(),
        rateLimitPerMinute: dto.rateLimitPerMinute,
      }),
    })
  } catch {
    if (USE_MOCK_API) return createLocalMock()
    throw new ApiError('Unable to reach the API keys service.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return createLocalMock()
    let message = `Failed to create API key (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string }
        message = body.message ?? message
      } catch {
        // Keep default
      }
    }
    throw new ApiError(message, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return createLocalMock()
    throw new ApiError('Unexpected response format from API keys service.', response.status)
  }
  const payload = (await response.json()) as { metadata: BackendApiKey; key: string }
  return { apiKey: normalizeKey(payload.metadata), plainTextKey: payload.key }
}

export async function revokeApiKey(id: number): Promise<void> {
  const revokeLocal = () => {
    mockKeysStore = mockKeysStore.map((item) =>
      item.id === id ? { ...item, isActive: false } : item,
    )
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/api-keys/${id}`, {
      method: 'DELETE',
      headers: getHeaders(),
    })
  } catch {
    if (USE_MOCK_API) {
      revokeLocal()
      return
    }
    throw new ApiError('Unable to reach the API keys service.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      revokeLocal()
      return
    }
    throw new ApiError(`Failed to revoke API key (HTTP ${response.status}).`, response.status)
  }

  revokeLocal()
}
