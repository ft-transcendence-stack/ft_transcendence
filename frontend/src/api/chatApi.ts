import { ApiError, getStoredToken, parseErrorResponse } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API } from '@/api/config'
import { CHAT_UNREAD_CHANGED_EVENT, emitWorkspaceEvent } from '@/lib/events'
import {
  getMockFriendsSnapshot,
  getMockUserById,
  mapFriend,
  type FriendUserDto,
} from '@/api/friendsApi'

export interface ChatMessageDto {
  id: number
  senderId: number
  receiverId: number
  content: string
  isRead: boolean
  readAtUtc: string | null
  createdAtUtc: string
}

export interface ConversationSummaryDto {
  peer: FriendUserDto
  lastMessage: Pick<ChatMessageDto, 'content' | 'createdAtUtc' | 'senderId'> | null
  unreadCount: number
}

interface BackendConversation {
  partnerId: number
  partnerUsername: string
  partnerAvatarUrl: string | null
  partnerIsOnline: boolean
  lastMessageContent: string
  lastMessageAtUtc: string
  lastMessageSenderId: number
  unreadCount: number
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString()
}

let nextMockMessageId = 7000

const mockMessagesByPeer = new Map<number, ChatMessageDto[]>([
  [
    2,
    [
      {
        id: 6001,
        senderId: 2,
        receiverId: 1,
        content: 'Hey! Did you test the updated Docker Compose Nginx headers for SignalR?',
        isRead: true,
        readAtUtc: minutesAgo(48),
        createdAtUtc: minutesAgo(52),
      },
      {
        id: 6002,
        senderId: 1,
        receiverId: 2,
        content: 'Yes—/hub/notifications upgrades cleanly and reconnect backoff works as expected.',
        isRead: true,
        readAtUtc: minutesAgo(45),
        createdAtUtc: minutesAgo(46),
      },
      {
        id: 6003,
        senderId: 2,
        receiverId: 1,
        content: 'Awesome. I also pushed the PostgreSQL backup runbook update to Knowledge Base.',
        isRead: false,
        readAtUtc: null,
        createdAtUtc: minutesAgo(9),
      },
    ],
  ],
  [
    3,
    [
      {
        id: 6010,
        senderId: 3,
        receiverId: 1,
        content: 'Quick question on CommentCreated payload fields—is authorAvatarUrl nullable?',
        isRead: true,
        readAtUtc: minutesAgo(115),
        createdAtUtc: minutesAgo(120),
      },
      {
        id: 6011,
        senderId: 1,
        receiverId: 3,
        content: 'Yep, nullable string. The frontend falls back to user initials when null.',
        isRead: true,
        readAtUtc: minutesAgo(110),
        createdAtUtc: minutesAgo(112),
      },
      {
        id: 6012,
        senderId: 3,
        receiverId: 1,
        content: 'Perfect, aligning the SignalR DTO now.',
        isRead: false,
        readAtUtc: null,
        createdAtUtc: minutesAgo(26),
      },
    ],
  ],
  [
    4,
    [
      {
        id: 6020,
        senderId: 4,
        receiverId: 1,
        content: 'EF Core migration 20261130113529_InitialCreate is applied on staging.',
        isRead: true,
        readAtUtc: minutesAgo(240),
        createdAtUtc: minutesAgo(245),
      },
    ],
  ],
])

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

function buildMockConversations(currentUserId: number): ConversationSummaryDto[] {
  const friends = getMockFriendsSnapshot()
  const peerMap = new Map<number, FriendUserDto>()
  for (const friend of friends) {
    peerMap.set(friend.id, friend)
  }
  for (const peerId of mockMessagesByPeer.keys()) {
    if (!peerMap.has(peerId)) {
      const user = getMockUserById(peerId)
      if (user) peerMap.set(peerId, user)
    }
  }

  const summaries: ConversationSummaryDto[] = []
  for (const [peerId, peer] of peerMap.entries()) {
    const messages = mockMessagesByPeer.get(peerId) ?? []
    const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null
    const unreadCount = messages.filter(
      (msg) => msg.senderId === peerId && msg.receiverId === currentUserId && !msg.isRead,
    ).length
    if (lastMessage || friends.some((f) => f.id === peerId)) {
      summaries.push({ peer, lastMessage, unreadCount })
    }
  }

  return summaries.sort((a, b) => {
    const aTime = a.lastMessage ? new Date(a.lastMessage.createdAtUtc).getTime() : 0
    const bTime = b.lastMessage ? new Date(b.lastMessage.createdAtUtc).getTime() : 0
    return bTime - aTime
  })
}

export async function fetchConversations(
  currentUserId = 1,
  signal?: AbortSignal,
): Promise<ConversationSummaryDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/chat/conversations`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return buildMockConversations(currentUserId)
    throw new ApiError('Unable to reach the chat API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return buildMockConversations(currentUserId)
    throw new ApiError(`Failed to load conversations (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return buildMockConversations(currentUserId)
    throw new ApiError('Unexpected response format from chat API.', response.status)
  }
  return ((await response.json()) as BackendConversation[]).map((conversation) => ({
    peer: mapFriend({
      userId: conversation.partnerId, username: conversation.partnerUsername,
      avatarUrl: conversation.partnerAvatarUrl, isOnline: conversation.partnerIsOnline,
    }),
    lastMessage: {
      content: conversation.lastMessageContent, createdAtUtc: conversation.lastMessageAtUtc,
      senderId: conversation.lastMessageSenderId,
    },
    unreadCount: conversation.unreadCount,
  }))
}

export async function fetchMessages(
  peerUserId: number,
  signal?: AbortSignal,
): Promise<ChatMessageDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/chat/messages/${peerUserId}`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (USE_MOCK_API) return [...(mockMessagesByPeer.get(peerUserId) ?? [])]
    throw new ApiError('Unable to reach the chat API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return [...(mockMessagesByPeer.get(peerUserId) ?? [])]
    }
    throw new ApiError(`Failed to load messages (HTTP ${response.status}).`, response.status)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return [...(mockMessagesByPeer.get(peerUserId) ?? [])]
    throw new ApiError('Unexpected response format from chat API.', response.status)
  }
  return ((await response.json()) as { items: ChatMessageDto[] }).items
}

export async function sendMessage(
  receiverId: number,
  content: string,
  senderId = 1,
): Promise<ChatMessageDto> {
  const createLocal = (): ChatMessageDto => {
    const message: ChatMessageDto = {
      id: ++nextMockMessageId,
      senderId,
      receiverId,
      content: content.trim(),
      isRead: false,
      readAtUtc: null,
      createdAtUtc: new Date().toISOString(),
    }
    const existing = mockMessagesByPeer.get(receiverId) ?? []
    mockMessagesByPeer.set(receiverId, [...existing, message])
    return message
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/chat/messages/${receiverId}`, {
      method: 'POST',
      headers: getHeaders(true),
      body: JSON.stringify({ content: content.trim() }),
    })
  } catch {
    if (USE_MOCK_API) return createLocal()
    throw new ApiError('Unable to reach the chat API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    if (shouldFallbackInDev(response)) return createLocal()
    throw await parseErrorResponse(response)
  }
  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) return createLocal()
    throw new ApiError('Unexpected response format from chat API.', response.status)
  }
  return (await response.json()) as ChatMessageDto
}

export async function markConversationRead(
  peerUserId: number,
  currentUserId = 1,
): Promise<void> {
  const markLocal = () => {
    const existing = mockMessagesByPeer.get(peerUserId)
    if (!existing) return
    const now = new Date().toISOString()
    mockMessagesByPeer.set(
      peerUserId,
      existing.map((msg) =>
        msg.senderId === peerUserId && msg.receiverId === currentUserId && !msg.isRead
          ? { ...msg, isRead: true, readAtUtc: now }
          : msg,
      ),
    )
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/api/chat/messages/${peerUserId}/read`,
      {
        method: 'POST',
        headers: getHeaders(),
      },
    )
    if (shouldFallbackInDev(response)) {
      markLocal()
    }
    if (response.ok || shouldFallbackInDev(response)) {
      emitWorkspaceEvent(CHAT_UNREAD_CHANGED_EVENT)
    }
  } catch {
    if (USE_MOCK_API) {
      markLocal()
      emitWorkspaceEvent(CHAT_UNREAD_CHANGED_EVENT)
    }
  }
}

export async function fetchUnreadChatCount(signal?: AbortSignal): Promise<number> {
  if (!getStoredToken() && !USE_MOCK_API) {
    return 0
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/chat/unread-count`, {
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

  const payload = (await response.json()) as { unreadCount?: number }
  return typeof payload.unreadCount === 'number' && payload.unreadCount > 0
    ? payload.unreadCount
    : 0
}
