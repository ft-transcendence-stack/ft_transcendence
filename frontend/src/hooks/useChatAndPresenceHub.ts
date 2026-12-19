import { useEffect, useRef, useState } from 'react'
import type { ChatMessageDto } from '@/api/chatApi'
import { fetchFriends } from '@/api/friendsApi'
import { createWorkspaceHub } from '@/lib/workspaceHub'

export type HubConnectionStatus = 'Connected' | 'Reconnecting' | 'Disconnected'

interface UseChatAndPresenceHubOptions {
  enabled?: boolean
  initialOnlineUserIds?: number[]
  onMessageReceived?: (message: ChatMessageDto) => void
  onMessagesRead?: (peerUserId: number) => void
  onReconnected?: () => void
}

export function useChatAndPresenceHub({
  enabled = true,
  initialOnlineUserIds,
  onMessageReceived,
  onMessagesRead,
  onReconnected,
}: UseChatAndPresenceHubOptions = {}): {
  connectionStatus: HubConnectionStatus
  onlineUserIds: Set<number>
} {
  const [connectionStatus, setConnectionStatus] =
    useState<HubConnectionStatus>('Disconnected')
  const [onlineOverrides, setOnlineOverrides] = useState<Map<number, boolean>>(
    () => new Map(),
  )

  const onMessageRef = useRef(onMessageReceived)
  const onReadRef = useRef(onMessagesRead)
  const onReconnectedRef = useRef(onReconnected)

  useEffect(() => {
    onMessageRef.current = onMessageReceived
    onReadRef.current = onMessagesRead
    onReconnectedRef.current = onReconnected
  })

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()

    const { connection, start } = createWorkspaceHub('/hub/chat', controller.signal)

    const handleUserOnline = (payload: number | { userId?: number; id?: number }) => {
      const userId =
        typeof payload === 'number' ? payload : (payload?.userId ?? payload?.id)
      if (typeof userId !== 'number') return
      setOnlineOverrides((prev) => {
        const next = new Map(prev)
        next.set(userId, true)
        return next
      })
    }

    const handleUserOffline = (payload: number | { userId?: number; id?: number }) => {
      const userId =
        typeof payload === 'number' ? payload : (payload?.userId ?? payload?.id)
      if (typeof userId !== 'number') return
      setOnlineOverrides((prev) => {
        const next = new Map(prev)
        next.set(userId, false)
        return next
      })
    }

    const handlePresenceUpdated = (payload: { userId?: number; isOnline?: boolean }) => {
      if (typeof payload?.userId !== 'number' || typeof payload?.isOnline !== 'boolean') {
        return
      }
      setOnlineOverrides((prev) => {
        const next = new Map(prev)
        next.set(payload.userId!, payload.isOnline!)
        return next
      })
    }

    const handleOnlineUsersList = (userIds: number[]) => {
      if (!Array.isArray(userIds)) return
      setOnlineOverrides((prev) => {
        const next = new Map(prev)
        for (const id of userIds) {
          if (typeof id === 'number') next.set(id, true)
        }
        return next
      })
    }

    const handleIncomingMessage = (message: ChatMessageDto) => {
      if (message && typeof message.id === 'number') {
        onMessageRef.current?.(message)
      }
    }

    const handleMessagesRead = (payload: number | { peerUserId?: number; readerId?: number }) => {
      const peerId =
        typeof payload === 'number' ? payload : (payload?.peerUserId ?? payload?.readerId)
      if (typeof peerId === 'number') {
        onReadRef.current?.(peerId)
      }
    }

    connection.on('UserOnline', handleUserOnline)
    connection.on('UserOffline', handleUserOffline)
    connection.on('PresenceUpdated', handlePresenceUpdated)
    connection.on('OnlineUsers', handleOnlineUsersList)
    connection.on('ReceiveMessage', handleIncomingMessage)
    connection.on('MessageReceived', handleIncomingMessage)
    connection.on('DirectMessageReceived', handleIncomingMessage)
    connection.on('MessagesRead', handleMessagesRead)

    connection.onreconnecting(() => {
      if (!controller.signal.aborted) setConnectionStatus('Reconnecting')
    })

    connection.onreconnected(() => {
      if (controller.signal.aborted) return
      setConnectionStatus('Connected')
      onReconnectedRef.current?.()
      void fetchFriends().then((friends) => {
        if (!controller.signal.aborted) {
          setOnlineOverrides(new Map(friends.map((friend) => [friend.id, friend.isOnline])))
        }
      }).catch(() => undefined)
    })

    connection.onclose(() => {
      if (!controller.signal.aborted) setConnectionStatus('Disconnected')
    })

    void start()
      .then(() => {
        if (!controller.signal.aborted) setConnectionStatus('Connected')
      })
      .catch(() => {
        if (!controller.signal.aborted) setConnectionStatus('Disconnected')
      })

    return () => {
      controller.abort()
      connection.off('UserOnline', handleUserOnline)
      connection.off('UserOffline', handleUserOffline)
      connection.off('PresenceUpdated', handlePresenceUpdated)
      connection.off('OnlineUsers', handleOnlineUsersList)
      connection.off('ReceiveMessage', handleIncomingMessage)
      connection.off('MessageReceived', handleIncomingMessage)
      connection.off('DirectMessageReceived', handleIncomingMessage)
      connection.off('MessagesRead', handleMessagesRead)
      connection.stop().catch(() => undefined)
    }
  }, [enabled])

  const onlineUserIds = new Set<number>(initialOnlineUserIds ?? [])
  for (const [userId, isOnline] of onlineOverrides.entries()) {
    if (isOnline) {
      onlineUserIds.add(userId)
    } else {
      onlineUserIds.delete(userId)
    }
  }

  return { connectionStatus, onlineUserIds }
}
