import { ApiError, getStoredToken } from '@/api/authApi'

export type FriendshipStatus = 'Pending' | 'Accepted' | 'Declined' | 'Blocked'

export interface FriendUserDto {
  id: number
  username: string
  displayName: string
  email: string
  role: 'Member' | 'Moderator' | 'Admin'
  avatarUrl: string | null
  isOnline: boolean
  lastSeenAtUtc?: string | null
}

export interface FriendRequestDto {
  id: number
  requesterId: number
  addresseeId: number
  direction: 'incoming' | 'outgoing'
  user: FriendUserDto
  status: FriendshipStatus
  createdAtUtc: string
}

export interface DiscoverUserDto extends FriendUserDto {
  relationship: 'none' | 'friends' | 'incoming_request' | 'outgoing_request'
  requestId?: number
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString()
}

// Shared local dev directory of teammates
const MOCK_USERS: FriendUserDto[] = [
  {
    id: 2,
    username: 'sara.chen',
    displayName: 'Sara Chen',
    email: 'sara@onboardme.dev',
    role: 'Admin',
    avatarUrl: null,
    isOnline: true,
    lastSeenAtUtc: minutesAgo(1),
  },
  {
    id: 3,
    username: 'omar.haddad',
    displayName: 'Omar Haddad',
    email: 'omar@onboardme.dev',
    role: 'Moderator',
    avatarUrl: null,
    isOnline: true,
    lastSeenAtUtc: minutesAgo(3),
  },
  {
    id: 4,
    username: 'tariq.mansour',
    displayName: 'Tariq Mansour',
    email: 'tariq@onboardme.dev',
    role: 'Member',
    avatarUrl: null,
    isOnline: false,
    lastSeenAtUtc: minutesAgo(74),
  },
  {
    id: 5,
    username: 'lina.darwish',
    displayName: 'Lina Darwish',
    email: 'lina@onboardme.dev',
    role: 'Member',
    avatarUrl: null,
    isOnline: true,
    lastSeenAtUtc: minutesAgo(2),
  },
  {
    id: 6,
    username: 'karim.nassar',
    displayName: 'Karim Nassar',
    email: 'karim@onboardme.dev',
    role: 'Member',
    avatarUrl: null,
    isOnline: true,
    lastSeenAtUtc: minutesAgo(8),
  },
  {
    id: 7,
    username: 'maya.patel',
    displayName: 'Maya Patel',
    email: 'maya@onboardme.dev',
    role: 'Moderator',
    avatarUrl: null,
    isOnline: false,
    lastSeenAtUtc: minutesAgo(210),
  },
  {
    id: 8,
    username: 'rami.khoury',
    displayName: 'Rami Khoury',
    email: 'rami@onboardme.dev',
    role: 'Member',
    avatarUrl: null,
    isOnline: true,
    lastSeenAtUtc: minutesAgo(5),
  },
]

const mockFriendIds = new Set<number>([2, 3, 4])

let nextMockRequestId = 300
let mockRequests: FriendRequestDto[] = [
  {
    id: 201,
    requesterId: 5,
    addresseeId: 1,
    direction: 'incoming',
    user: MOCK_USERS.find((u) => u.id === 5)!,
    status: 'Pending',
    createdAtUtc: minutesAgo(38),
  },
  {
    id: 202,
    requesterId: 6,
    addresseeId: 1,
    direction: 'incoming',
    user: MOCK_USERS.find((u) => u.id === 6)!,
    status: 'Pending',
    createdAtUtc: minutesAgo(165),
  },
  {
    id: 203,
    requesterId: 1,
    addresseeId: 7,
    direction: 'outgoing',
    user: MOCK_USERS.find((u) => u.id === 7)!,
    status: 'Pending',
    createdAtUtc: minutesAgo(290),
  },
]

export function getMockUserById(userId: number): FriendUserDto | undefined {
  return MOCK_USERS.find((u) => u.id === userId)
}

export function getMockFriendsSnapshot(): FriendUserDto[] {
  return MOCK_USERS.filter((u) => mockFriendIds.has(u.id)).map((u) => ({ ...u }))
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
  if (!import.meta.env.DEV) return false
  const contentType = response.headers.get('content-type') ?? ''
  if (response.status === 404 || response.status === 405) return true
  if (response.status >= 500 && !contentType.includes('application/json')) return true
  return false
}

export async function fetchFriends(signal?: AbortSignal): Promise<FriendUserDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (import.meta.env.DEV) return getMockFriendsSnapshot()
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return getMockFriendsSnapshot()
    throw new ApiError(`Failed to load friends (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) return getMockFriendsSnapshot()
    throw new ApiError('Unexpected response format from friends API.', response.status)
  }
  return (await response.json()) as FriendUserDto[]
}

export async function fetchFriendRequests(signal?: AbortSignal): Promise<FriendRequestDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/requests`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (import.meta.env.DEV) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError('Unable to reach the friend requests API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError(`Failed to load friend requests (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError('Unexpected response format from friend requests API.', response.status)
  }
  return (await response.json()) as FriendRequestDto[]
}

function searchMockUsers(query: string): DiscoverUserDto[] {
  const q = query.trim().toLowerCase()
  return MOCK_USERS.filter((user) => {
    if (!q) return true
    return (
      user.displayName.toLowerCase().includes(q) ||
      user.username.toLowerCase().includes(q) ||
      user.email.toLowerCase().includes(q)
    )
  }).map((user) => {
    if (mockFriendIds.has(user.id)) {
      return { ...user, relationship: 'friends' }
    }
    const pending = mockRequests.find((r) => r.user.id === user.id && r.status === 'Pending')
    if (pending) {
      return {
        ...user,
        relationship: pending.direction === 'incoming' ? 'incoming_request' : 'outgoing_request',
        requestId: pending.id,
      }
    }
    return { ...user, relationship: 'none' }
  })
}

export async function searchUsers(
  query: string,
  signal?: AbortSignal,
): Promise<DiscoverUserDto[]> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/users/search${qs}`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (import.meta.env.DEV) return searchMockUsers(query)
    throw new ApiError('Unable to reach the user search API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return searchMockUsers(query)
    throw new ApiError(`User search failed (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) return searchMockUsers(query)
    throw new ApiError('Unexpected response format from user search API.', response.status)
  }
  return (await response.json()) as DiscoverUserDto[]
}

export async function sendFriendRequest(addresseeId: number): Promise<FriendRequestDto> {
  const createLocalMock = (): FriendRequestDto => {
    const existing = mockRequests.find((r) => r.user.id === addresseeId)
    if (existing) return existing
    const target = MOCK_USERS.find((u) => u.id === addresseeId)
    if (!target) {
      throw new ApiError('User not found.', 404)
    }
    const created: FriendRequestDto = {
      id: ++nextMockRequestId,
      requesterId: 1,
      addresseeId,
      direction: 'outgoing',
      user: target,
      status: 'Pending',
      createdAtUtc: new Date().toISOString(),
    }
    mockRequests = [created, ...mockRequests]
    return created
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/requests`, {
      method: 'POST',
      headers: getHeaders(true),
      body: JSON.stringify({ addresseeId }),
    })
  } catch {
    if (import.meta.env.DEV) return createLocalMock()
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return createLocalMock()
    throw new ApiError(`Failed to send friend request (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) return createLocalMock()
    throw new ApiError('Unexpected response format.', response.status)
  }
  return (await response.json()) as FriendRequestDto
}

export async function acceptFriendRequest(requestId: number): Promise<FriendUserDto | null> {
  const acceptLocalMock = (): FriendUserDto | null => {
    const req = mockRequests.find((r) => r.id === requestId)
    if (!req) return null
    mockFriendIds.add(req.user.id)
    mockRequests = mockRequests.filter((r) => r.id !== requestId)
    return { ...req.user }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/requests/${requestId}/accept`, {
      method: 'POST',
      headers: getHeaders(),
    })
  } catch {
    if (import.meta.env.DEV) return acceptLocalMock()
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) return acceptLocalMock()
    throw new ApiError(`Failed to accept friend request (HTTP ${response.status}).`, response.status)
  }
  return acceptLocalMock()
}

export async function declineOrCancelFriendRequest(requestId: number): Promise<void> {
  const removeLocal = () => {
    mockRequests = mockRequests.filter((r) => r.id !== requestId)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/requests/${requestId}`, {
      method: 'DELETE',
      headers: getHeaders(),
    })
  } catch {
    if (import.meta.env.DEV) {
      removeLocal()
      return
    }
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      removeLocal()
      return
    }
    throw new ApiError(`Failed to update friend request (HTTP ${response.status}).`, response.status)
  }
  removeLocal()
}

export async function removeFriend(friendUserId: number): Promise<void> {
  const removeLocal = () => {
    mockFriendIds.delete(friendUserId)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/${friendUserId}`, {
      method: 'DELETE',
      headers: getHeaders(),
    })
  } catch {
    if (import.meta.env.DEV) {
      removeLocal()
      return
    }
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      removeLocal()
      return
    }
    throw new ApiError(`Failed to remove friend (HTTP ${response.status}).`, response.status)
  }
  removeLocal()
}
