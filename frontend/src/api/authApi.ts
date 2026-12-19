import { API_BASE_URL } from '@/api/config'

export type UserRole =
  | 1
  | 2
  | 3
  | '1'
  | '2'
  | '3'
  | 'Member'
  | 'Moderator'
  | 'Admin'
  | 'User'
  | number
  | string

export interface LoginRequestDto {
  email: string
  password: string
}

export interface RegisterRequestDto {
  username: string
  email: string
  password: string
}

export interface AuthResponseDto {
  token: string
  id: number
  username: string
  email: string
  role: UserRole
  avatarUrl: string | null
}

export interface CurrentUserDto {
  id: number
  username: string
  email: string
  role: UserRole
  avatarUrl: string | null
  isOnline: boolean
  createdAtUtc: string
}

export interface ApiErrorPayload {
  message?: string
  detail?: string
  title?: string
  errors?: Record<string, string[]>
}

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors?: Record<string, string[]>

  constructor(
    message: string,
    status: number,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export function formatUserRole(role: UserRole | null | undefined): 'Member' | 'Moderator' | 'Admin' {
  if (role === 3 || role === '3') return 'Admin'
  if (role === 2 || role === '2') return 'Moderator'
  if (typeof role === 'string') {
    const normalized = role.trim().toLowerCase()
    if (normalized === 'admin' || normalized === 'administrator') return 'Admin'
    if (normalized === 'moderator') return 'Moderator'
  }
  return 'Member'
}

const TOKEN_STORAGE_KEY = 'onboardme_access_token'

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage failures
  }
}

export async function parseErrorResponse(response: Response, fallback?: string): Promise<ApiError> {
  const fallbackMessage =
    fallback ?? (response.status >= 500
      ? 'Server error. Please try again shortly.'
      : `Request failed with status ${response.status}.`)

  try {
    const payload = (await response.json()) as ApiErrorPayload
    const detail = payload.detail ?? payload.message
    if (detail) {
      return new ApiError(detail, response.status, payload.errors)
    }
    if (payload.errors) {
      const firstError = Object.values(payload.errors).flat()[0]
      return new ApiError(
        firstError ?? payload.title ?? fallbackMessage,
        response.status,
        payload.errors,
      )
    }
    if (payload.title) {
      return new ApiError(payload.title, response.status)
    }
  } catch {
    // Non-JSON response body
  }

  return new ApiError(fallbackMessage, response.status)
}

async function authFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    })
  } catch {
    throw new ApiError(
      'Unable to reach the authentication server. Verify the API is running and try again.',
      0,
    )
  }

  if (!response.ok) {
    throw await parseErrorResponse(response)
  }

  return (await response.json()) as T
}

export const authApi = {
  login(dto: LoginRequestDto): Promise<AuthResponseDto> {
    return authFetch<AuthResponseDto>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(dto),
    })
  },

  register(dto: RegisterRequestDto): Promise<AuthResponseDto> {
    return authFetch<AuthResponseDto>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(dto),
    })
  },

  getCurrentUser(token: string): Promise<CurrentUserDto> {
    return authFetch<CurrentUserDto>('/api/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
  },
}
