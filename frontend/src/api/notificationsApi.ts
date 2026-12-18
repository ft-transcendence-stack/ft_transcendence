import { ApiError, getStoredToken, parseErrorResponse } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API } from '@/api/config'

export type NotificationKind =
  | 'create'
  | 'update'
  | 'delete'
  | 'comment'
  | 'friend-request'
  | 'chat'

export interface AppNotificationDto {
  id: string
  type: NotificationKind
  title?: string
  message: string
  createdAtUtc: string
  read: boolean
  relatedEntityType?: string | null
  relatedEntityId?: number | null
}

interface RawBackendNotificationDto {
  id: number | string
  title?: string
  message: string
  type: number | string
  isRead?: boolean
  read?: boolean
  createdAtUtc: string
  relatedEntityType?: string | null
  relatedEntityId?: number | null
}


function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString()
}

let mockNotificationsStore: AppNotificationDto[] = [
  {
    id: 'n1',
    type: 'update',
    message: "Sara Chen updated 'PostgreSQL Automated Backup & PITR Runbook'",
    createdAtUtc: minutesAgo(4),
    read: false,
    relatedEntityType: 'Article',
    relatedEntityId: 107,
  },
  {
    id: 'n2',
    type: 'comment',
    message: "Omar Haddad commented on 'SignalR Real-Time Notification & Chat Hub'",
    createdAtUtc: minutesAgo(18),
    read: false,
    relatedEntityType: 'Article',
    relatedEntityId: 102,
  },
  {
    id: 'n3',
    type: 'friend-request',
    message: 'New friend request from Lina Darwish',
    createdAtUtc: minutesAgo(38),
    read: false,
    relatedEntityType: 'Friendship',
    relatedEntityId: 201,
  },
]

export function mapNotificationType(raw: number | string): NotificationKind {
  if (raw === 1 || raw === 'ArticleCreated' || raw === 'create') return 'create'
  if (raw === 2 || raw === 'ArticleUpdated' || raw === 'update') return 'update'
  if (raw === 7 || raw === 12 || raw === 'ArticleDeleted' || raw === 'delete') return 'delete'
  if (raw === 3 || raw === 8 || raw === 9 || raw === 'CommentAdded' || raw === 'comment') return 'comment'
  if (
    raw === 4 ||
    raw === 5 ||
    raw === 15 ||
    raw === 16 ||
    raw === 'FriendRequestReceived' ||
    raw === 'FriendRequestAccepted' ||
    raw === 'friend-request'
  ) {
    return 'friend-request'
  }
  if (raw === 17 || raw === 'DirectMessage' || raw === 'chat') return 'chat'
  return 'update'
}

export function normalizeNotification(raw: RawBackendNotificationDto): AppNotificationDto {
  return {
    id: String(raw.id),
    type: mapNotificationType(raw.type),
    title: raw.title,
    message: raw.message || raw.title || 'Workspace update',
    createdAtUtc: raw.createdAtUtc ?? new Date().toISOString(),
    read: Boolean(raw.isRead ?? raw.read ?? false),
    relatedEntityType: raw.relatedEntityType
      ? raw.relatedEntityType[0].toUpperCase() + raw.relatedEntityType.slice(1)
      : null,
    relatedEntityId: raw.relatedEntityId ?? null,
  }
}

function getHeaders(): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: 'application/json' }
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

export async function fetchNotifications(
  signal?: AbortSignal,
): Promise<AppNotificationDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/notifications`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return mockNotificationsStore.map((item) => ({ ...item }))
    throw new ApiError('Unable to reach the notifications API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return mockNotificationsStore.map((item) => ({ ...item }))
    }
    throw new ApiError(`Failed to load notifications (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return mockNotificationsStore.map((item) => ({ ...item }))
    throw new ApiError('Unexpected response format from notifications API.', response.status)
  }

  const payload = (await response.json()) as { items: RawBackendNotificationDto[] }
  return payload.items.map(normalizeNotification)
}

export async function markAllNotificationsRead(): Promise<void> {
  const markLocal = () => {
    mockNotificationsStore = mockNotificationsStore.map((item) => ({ ...item, read: true }))
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/notifications/read-all`, {
      method: 'PATCH',
      headers: getHeaders(),
    })
    if (!response.ok && !shouldFallbackInDev(response)) throw await parseErrorResponse(response)
    markLocal()
  } catch (error) {
    if (!USE_MOCK_API) throw error
    markLocal()
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const markLocal = () => {
    mockNotificationsStore = mockNotificationsStore.map((item) =>
      item.id === notificationId ? { ...item, read: true } : item,
    )
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/api/notifications/${encodeURIComponent(notificationId)}/read`,
      {
        method: 'PATCH',
        headers: getHeaders(),
      },
    )
    if (!response.ok && !shouldFallbackInDev(response)) throw await parseErrorResponse(response)
    markLocal()
  } catch (error) {
    if (!USE_MOCK_API) throw error
    markLocal()
  }
}
