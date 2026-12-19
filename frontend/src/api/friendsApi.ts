import { ApiError, formatUserRole, getStoredToken, parseErrorResponse, type UserRole } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API, apiFileUrl } from '@/api/config'
import { emitWorkspaceEvent, FRIENDS_CHANGED_EVENT } from '@/lib/events'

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

interface BackendFriend {
  userId: number
  username: string
  avatarUrl: string | null
  isOnline: boolean
}

interface BackendFriendRequest {
  requestId: number
  requesterId: number
  requesterUsername: string
  requesterAvatarUrl: string | null
  addresseeId: number
  addresseeUsername: string
  addresseeAvatarUrl: string | null
  status: number
  createdAtUtc: string
}

export function mapFriend(user: BackendFriend, role: UserRole = 'Member'): FriendUserDto {
  return {
    id: user.userId, username: user.username, displayName: user.username,
    email: '', role: formatUserRole(role), avatarUrl: user.avatarUrl ? apiFileUrl(user.avatarUrl) : null,
    isOnline: user.isOnline,
  }
}

function mapRequest(request: BackendFriendRequest, direction: FriendRequestDto['direction']): FriendRequestDto {
  const incoming = direction === 'incoming'
  const user = mapFriend({
    userId: incoming ? request.requesterId : request.addresseeId,
    username: incoming ? request.requesterUsername : request.addresseeUsername,
    avatarUrl: incoming ? request.requesterAvatarUrl : request.addresseeAvatarUrl,
    isOnline: false,
  })
  const statuses: FriendshipStatus[] = ['Pending', 'Accepted', 'Declined', 'Blocked']
  return {
    id: request.requestId, requesterId: request.requesterId, addresseeId: request.addresseeId,
    createdAtUtc: request.createdAtUtc, status: statuses[request.status] ?? 'Pending', direction, user,
  }
}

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
  if (!USE_MOCK_API) return false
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
    if (USE_MOCK_API) return getMockFriendsSnapshot()
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return getMockFriendsSnapshot()
    throw new ApiError(`Failed to load friends (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return getMockFriendsSnapshot()
    throw new ApiError('Unexpected response format from friends API.', response.status)
  }
  return ((await response.json()) as BackendFriend[]).map((friend) => mapFriend(friend))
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
    if (USE_MOCK_API) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError('Unable to reach the friend requests API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError(`Failed to load friend requests (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return mockRequests.map((r) => ({ ...r }))
    throw new ApiError('Unexpected response format from friend requests API.', response.status)
  }
  const payload = (await response.json()) as { incoming: BackendFriendRequest[]; outgoing: BackendFriendRequest[] }
  return [
    ...payload.incoming.map((request) => mapRequest(request, 'incoming')),
    ...payload.outgoing.map((request) => mapRequest(request, 'outgoing')),
  ]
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
  friends: FriendUserDto[] = [],
  requests: FriendRequestDto[] = [],
  currentUserId?: number,
): Promise<DiscoverUserDto[]> {
  const qs = new URLSearchParams({ query: query.trim(), pageSize: '50' })
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/users?${qs}`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return searchMockUsers(query)
    throw new ApiError('Unable to reach the user search API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return searchMockUsers(query)
    throw new ApiError(`User search failed (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return searchMockUsers(query)
    throw new ApiError('Unexpected response format from user search API.', response.status)
  }
  const payload = (await response.json()) as { items: (Omit<BackendFriend, 'userId'> & { id: number; role: UserRole })[] }
  return payload.items.filter((item) => item.id !== currentUserId).map((item): DiscoverUserDto => {
    const user = mapFriend({ ...item, userId: item.id }, item.role)
    const pending = requests.find((request) => request.user.id === user.id)
    const relationship = friends.some((friend) => friend.id === user.id) ? 'friends'
      : pending?.direction === 'incoming' ? 'incoming_request'
      : pending ? 'outgoing_request' : 'none'
    return { ...user, relationship, requestId: pending?.id }
  })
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
    response = await fetch(`${API_BASE_URL}/api/friends/requests/${addresseeId}`, {
      method: 'POST',
      headers: getHeaders(),
    })
  } catch {
    if (USE_MOCK_API) return createLocalMock()
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      const created = createLocalMock()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return created
    }
    throw await parseErrorResponse(response)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      const created = createLocalMock()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return created
    }
    throw new ApiError('Unexpected response format.', response.status)
  }
  const created = mapRequest(await response.json(), 'outgoing')
  emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
  return created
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
    if (USE_MOCK_API) {
      const accepted = acceptLocalMock()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return accepted
    }
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      const accepted = acceptLocalMock()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return accepted
    }
    throw new ApiError(`Failed to accept friend request (HTTP ${response.status}).`, response.status)
  }
  const accepted = mapFriend(await response.json())
  emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
  return accepted
}

export async function declineOrCancelFriendRequest(requestId: number, direction: FriendRequestDto['direction']): Promise<void> {
  const removeLocal = () => {
    mockRequests = mockRequests.filter((r) => r.id !== requestId)
  }

  let response: Response
  try {
    const action = direction === 'incoming' ? '/decline' : ''
    response = await fetch(`${API_BASE_URL}/api/friends/requests/${requestId}${action}`, {
      method: direction === 'incoming' ? 'POST' : 'DELETE',
      headers: getHeaders(),
    })
  } catch {
    if (USE_MOCK_API) {
      removeLocal()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return
    }
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      removeLocal()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return
    }
    throw new ApiError(`Failed to update friend request (HTTP ${response.status}).`, response.status)
  }
  removeLocal()
  emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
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
    if (USE_MOCK_API) {
      removeLocal()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return
    }
    throw new ApiError('Unable to reach the friends API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      removeLocal()
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      return
    }
    throw new ApiError(`Failed to remove friend (HTTP ${response.status}).`, response.status)
  }
  removeLocal()
  emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
}

export async function fetchIncomingFriendRequestCount(signal?: AbortSignal): Promise<number> {
  if (!getStoredToken() && !USE_MOCK_API) {
    return 0
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/friends/requests`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return 0
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok || !contentType.includes('application/json')) {
    return 0
  }

  const payload = (await response.json()) as { incoming?: BackendFriendRequest[] }
  return Array.isArray(payload.incoming) ? payload.incoming.length : 0
}
