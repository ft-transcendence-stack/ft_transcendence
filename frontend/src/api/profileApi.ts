import { ApiError, formatUserRole, getStoredToken, type UserRole } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API, apiFileUrl } from '@/api/config'

export type UserPresenceStatus = 'Online' | 'Away' | 'Offline'

export const PRESENCE_STORAGE_KEY = 'onboardme_user_presence'
export const PRESENCE_CHANGE_EVENT = 'onboardme:presence-change'

export function getStoredPresence(fallback: UserPresenceStatus = 'Online'): UserPresenceStatus {
  if (typeof window === 'undefined') return fallback
  try {
    const saved = window.localStorage.getItem(PRESENCE_STORAGE_KEY)
    if (saved === 'Online' || saved === 'Away' || saved === 'Offline') {
      return saved
    }
  } catch {
    // Ignore storage errors
  }
  return fallback
}

export function setStoredPresence(presence: UserPresenceStatus): void {
  mockProfileStore = {
    ...mockProfileStore,
    presence,
    isOnline: presence !== 'Offline',
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PRESENCE_STORAGE_KEY, presence)
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(
      new CustomEvent<UserPresenceStatus>(PRESENCE_CHANGE_EVENT, { detail: presence }),
    )
  }
}

export interface UserProfileDto {
  id: number
  username: string
  displayName: string
  email: string
  role: 'Member' | 'Moderator' | 'Admin'
  bio: string
  avatarUrl: string | null
  isOnline: boolean
  presence: UserPresenceStatus
  createdAtUtc: string
}

export interface UpdateProfileRequestDto {
  displayName: string
  bio: string
  presence: UserPresenceStatus
}

export const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024 // 2 MB

export const ALLOWED_AVATAR_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const

const ALLOWED_AVATAR_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
])

export const AVATAR_ACCEPT_ATTRIBUTE = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp'

export type AvatarValidationResult =
  | { valid: true }
  | { valid: false; reason: string }

function getExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.')
  return dotIndex < 0 ? '' : filename.slice(dotIndex).toLowerCase()
}

export function validateAvatarFile(file: File): AvatarValidationResult {
  if (!file.name || file.name.trim().length === 0) {
    return { valid: false, reason: 'File name is required.' }
  }
  if (file.name.length > 255) {
    return { valid: false, reason: 'File name exceeds the 255-character limit.' }
  }
  if (file.size === 0) {
    return { valid: false, reason: 'Selected image file is empty.' }
  }
  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(2)
    return {
      valid: false,
      reason: `Image size (${mb} MB) exceeds the 2 MB limit.`,
    }
  }

  const ext = getExtension(file.name)
  const extAllowed = (ALLOWED_AVATAR_EXTENSIONS as readonly string[]).includes(ext)
  const mimeAllowed = file.type ? ALLOWED_AVATAR_MIME_TYPES.has(file.type.toLowerCase()) : false

  if (!extAllowed || (file.type && !mimeAllowed)) {
    return {
      valid: false,
      reason: 'Only PNG, JPG, and WEBP images are supported.',
    }
  }

  return { valid: true }
}


interface RawProfilePayload {
  id: number
  username: string
  displayName?: string
  email: string
  role: UserRole
  bio?: string
  avatarUrl?: string | null
  isOnline?: boolean
  presence?: UserPresenceStatus
  createdAtUtc?: string
}

let mockProfileStore: UserProfileDto = {
  id: 1,
  username: 'yaman.alrifai',
  displayName: 'Yaman Alrifai',
  email: 'yaman@onboardme.dev',
  role: 'Admin',
  bio: 'Frontend architecture & developer documentation tooling for OnBoardme.',
  avatarUrl: null,
  isOnline: true,
  presence: 'Online',
  createdAtUtc: '2026-10-12T09:15:00.000Z',
}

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

function normalizeProfile(raw: RawProfilePayload): UserProfileDto {
  const isOnline = raw.isOnline ?? true
  return {
    id: raw.id,
    username: raw.username,
    displayName: raw.displayName?.trim() || raw.username,
    email: raw.email,
    role: formatUserRole(raw.role),
    bio: raw.bio ?? '',
    avatarUrl: raw.avatarUrl ? apiFileUrl(raw.avatarUrl) : null,
    isOnline,
    presence: raw.presence ?? (isOnline ? 'Online' : 'Offline'),
    createdAtUtc: raw.createdAtUtc ?? new Date().toISOString(),
  }
}

export async function fetchCurrentProfile(
  signal?: AbortSignal,
  sessionFallback?: {
    id: number
    username: string
    email: string
    role: 'Member' | 'Moderator' | 'Admin'
    avatarUrl: string | null
    isOnline: boolean
  },
): Promise<UserProfileDto> {
  const getLocalFallback = (): UserProfileDto => {
    const storedPresence = getStoredPresence(mockProfileStore.presence)
    if (sessionFallback && mockProfileStore.email !== sessionFallback.email) {
      mockProfileStore = {
        ...mockProfileStore,
        id: sessionFallback.id,
        displayName: sessionFallback.username,
        username: sessionFallback.username.toLowerCase().replace(/\s+/g, '.'),
        email: sessionFallback.email,
        role: sessionFallback.role,
        avatarUrl: sessionFallback.avatarUrl ?? mockProfileStore.avatarUrl,
        presence: storedPresence,
        isOnline: storedPresence !== 'Offline',
      }
    } else {
      mockProfileStore = {
        ...mockProfileStore,
        presence: storedPresence,
        isOnline: storedPresence !== 'Offline',
      }
    }
    return { ...mockProfileStore }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/users/me`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return getLocalFallback()
    throw new ApiError('Unable to reach the profile API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return getLocalFallback()
    }
    throw new ApiError(`Failed to load profile (HTTP ${response.status}).`, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return getLocalFallback()
    throw new ApiError('Unexpected response format from profile API.', response.status)
  }

  const payload = (await response.json()) as RawProfilePayload
  return normalizeProfile(payload)
}

export async function updateProfile(
  dto: UpdateProfileRequestDto,
): Promise<UserProfileDto> {
  const applyLocalFallback = (): UserProfileDto => {
    mockProfileStore = {
      ...mockProfileStore,
      displayName: dto.displayName.trim(),
      bio: dto.bio.trim(),
      presence: dto.presence,
      isOnline: dto.presence !== 'Offline',
    }
    setStoredPresence(dto.presence)
    return { ...mockProfileStore }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/users/me`, {
      method: 'PUT',
      headers: getHeaders(true),
      body: JSON.stringify({
        username: dto.displayName.trim(),
      }),
    })
  } catch {
    if (USE_MOCK_API) return applyLocalFallback()
    throw new ApiError('Unable to reach the profile API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return applyLocalFallback()
    }
    let message = `Failed to update profile (HTTP ${response.status}).`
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
    if (USE_MOCK_API) return applyLocalFallback()
    throw new ApiError('Unexpected response format from profile API.', response.status)
  }

  const payload = (await response.json()) as RawProfilePayload
  const normalized = normalizeProfile(payload)
  mockProfileStore = normalized
  setStoredPresence(normalized.presence)
  return normalized
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read selected image.'))
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Invalid image data.'))
      }
    }
    reader.readAsDataURL(file)
  })
}

async function simulateDevAvatarUpload(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ avatarUrl: string }> {
  onProgress?.(25)
  const dataUrl = await readImageAsDataUrl(file)
  await new Promise((resolve) => window.setTimeout(resolve, 120))
  onProgress?.(70)
  await new Promise((resolve) => window.setTimeout(resolve, 120))
  onProgress?.(100)
  mockProfileStore = { ...mockProfileStore, avatarUrl: dataUrl }
  return { avatarUrl: dataUrl }
}

export async function uploadAvatar(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ avatarUrl: string }> {
  const validation = validateAvatarFile(file)
  if (!validation.valid) {
    throw new ApiError(validation.reason, 400)
  }

  const token = getStoredToken()
  const formData = new FormData()
  formData.append('file', file)
  formData.append('type', 'Avatar')

  const endpoint = `${API_BASE_URL}/api/users/me/avatar`

  try {
    return await new Promise<{ avatarUrl: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('PUT', endpoint, true)
      xhr.setRequestHeader('Accept', 'application/json')
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)))
        }
      }

      xhr.onerror = () => reject(new ApiError('Network error while uploading avatar.', 0))

      xhr.onload = () => {
        const contentType = xhr.getResponseHeader('content-type') ?? ''
        if (xhr.status >= 200 && xhr.status < 300 && contentType.includes('application/json')) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { avatarUrl?: string }
            if (parsed.avatarUrl) {
              onProgress?.(100)
              const avatarUrl = apiFileUrl(parsed.avatarUrl)
              mockProfileStore = { ...mockProfileStore, avatarUrl }
              resolve({ avatarUrl })
              return
            }
          } catch {
            // Fall through
          }
        }
        reject(new ApiError(`Failed to upload avatar (HTTP ${xhr.status}).`, xhr.status))
      }

      xhr.send(formData)
    })
  } catch (error) {
    const canFallback =
      USE_MOCK_API &&
      error instanceof ApiError &&
      (error.status === 0 || error.status === 404 || error.status === 405 || error.status >= 500)

    if (canFallback) {
      return simulateDevAvatarUpload(file, onProgress)
    }
    throw error
  }
}

export async function deleteAvatar(): Promise<void> {
  const clearLocal = () => {
    mockProfileStore = { ...mockProfileStore, avatarUrl: null }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/users/me/avatar`, {
      method: 'DELETE',
      headers: getHeaders(),
    })
  } catch {
    if (USE_MOCK_API) {
      clearLocal()
      return
    }
    throw new ApiError('Unable to reach the profile API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      clearLocal()
      return
    }
    throw new ApiError(`Failed to remove avatar (HTTP ${response.status}).`, response.status)
  }

  clearLocal()
}
