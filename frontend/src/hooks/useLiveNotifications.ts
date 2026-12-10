import { useCallback, useEffect, useState } from 'react'
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { getStoredToken } from '@/api/authApi'
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotification,
  type AppNotificationDto,
} from '@/api/notificationsApi'

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

const NOTIFICATION_HUB_URL = `${API_BASE_URL}/hub/notifications`

export function useLiveNotifications(enabled = true) {
  const [notifications, setNotifications] = useState<AppNotificationDto[]>([])
  const [connectionStatus, setConnectionStatus] = useState<
    'connected' | 'reconnecting' | 'offline'
  >('offline')

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    fetchNotifications(controller.signal)
      .then((items) => setNotifications(items))
      .catch(() => {
        // Keep empty list on transient error
      })
    return () => controller.abort()
  }, [enabled])

  useEffect(() => {
    if (!enabled) return

    let isDisposed = false
    const connection = new HubConnectionBuilder()
      .withUrl(NOTIFICATION_HUB_URL, {
        accessTokenFactory: () => getStoredToken() ?? '',
      })
      .withAutomaticReconnect()
      .configureLogging(import.meta.env.DEV ? LogLevel.None : LogLevel.Warning)
      .build()

    const pushNotification = (item: AppNotificationDto) => {
      setNotifications((prev) => {
        if (prev.some((existing) => existing.id === item.id)) {
          return prev
        }
        return [item, ...prev].slice(0, 50)
      })
    }

    const handleArticleCreated = (article: { id?: number; title?: string; authorUsername?: string | null }) => {
      pushNotification({
        id: `article-created-${article?.id ?? Date.now()}`,
        type: 'create',
        message: `${article?.authorUsername ?? 'A teammate'} published '${article?.title ?? 'a new article'}'`,
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Article',
        relatedEntityId: article?.id ?? null,
      })
    }

    const handleArticleUpdated = (article: { id?: number; title?: string; authorUsername?: string | null }) => {
      pushNotification({
        id: `article-updated-${article?.id ?? Date.now()}-${Date.now()}`,
        type: 'update',
        message: `${article?.authorUsername ?? 'A teammate'} updated '${article?.title ?? 'an article'}'`,
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Article',
        relatedEntityId: article?.id ?? null,
      })
    }

    const handleArticleDeleted = (payload: number | { id?: number; title?: string }) => {
      const title = typeof payload === 'object' ? payload?.title : undefined
      pushNotification({
        id: `article-deleted-${Date.now()}`,
        type: 'delete',
        message: title ? `Article '${title}' was removed` : 'An article was removed',
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Article',
        relatedEntityId: null,
      })
    }

    const handleCommentCreated = (comment: { id?: number; articleId?: number; authorUsername?: string }) => {
      pushNotification({
        id: `comment-${comment?.id ?? Date.now()}`,
        type: 'comment',
        message: `${comment?.authorUsername ?? 'Someone'} commented on article #${comment?.articleId ?? ''}`.trim(),
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Article',
        relatedEntityId: comment?.articleId ?? null,
      })
    }

    const handleFriendRequest = (payload: { id?: number; requesterUsername?: string; displayName?: string }) => {
      const fromName = payload?.displayName ?? payload?.requesterUsername ?? 'A teammate'
      pushNotification({
        id: `friend-req-${payload?.id ?? Date.now()}`,
        type: 'friend-request',
        message: `New friend request from ${fromName}`,
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Friendship',
        relatedEntityId: payload?.id ?? null,
      })
    }

    const handleFriendAccepted = (payload: { id?: number; username?: string; displayName?: string }) => {
      const name = payload?.displayName ?? payload?.username ?? 'A teammate'
      pushNotification({
        id: `friend-acc-${payload?.id ?? Date.now()}`,
        type: 'friend-request',
        message: `${name} accepted your friend request`,
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Friendship',
        relatedEntityId: payload?.id ?? null,
      })
    }

    const handleMessageReceived = (payload: { id?: number; senderId?: number; senderUsername?: string }) => {
      pushNotification({
        id: `chat-msg-${payload?.id ?? Date.now()}`,
        type: 'chat',
        message: `New direct message from ${payload?.senderUsername ?? `user #${payload?.senderId ?? ''}`}`,
        createdAtUtc: new Date().toISOString(),
        read: false,
        relatedEntityType: 'Chat',
        relatedEntityId: payload?.senderId ?? null,
      })
    }

    const handleGenericNotification = (raw: Parameters<typeof normalizeNotification>[0]) => {
      if (raw) {
        pushNotification(normalizeNotification(raw))
      }
    }

    connection.on('ArticleCreated', handleArticleCreated)
    connection.on('ArticleUpdated', handleArticleUpdated)
    connection.on('ArticleDeleted', handleArticleDeleted)
    connection.on('CommentCreated', handleCommentCreated)
    connection.on('CommentAdded', handleCommentCreated)
    connection.on('FriendRequestReceived', handleFriendRequest)
    connection.on('FriendRequestAccepted', handleFriendAccepted)
    connection.on('ReceiveMessage', handleMessageReceived)
    connection.on('MessageReceived', handleMessageReceived)
    connection.on('NotificationReceived', handleGenericNotification)

    connection.onreconnecting(() => {
      if (!isDisposed) setConnectionStatus('reconnecting')
    })

    connection.onreconnected(() => {
      if (!isDisposed) setConnectionStatus('connected')
    })

    connection.onclose(() => {
      if (!isDisposed) setConnectionStatus('offline')
    })

    connection
      .start()
      .then(() => {
        if (!isDisposed) setConnectionStatus('connected')
      })
      .catch(() => {
        if (!isDisposed) setConnectionStatus('offline')
      })

    return () => {
      isDisposed = true
      connection.off('ArticleCreated', handleArticleCreated)
      connection.off('ArticleUpdated', handleArticleUpdated)
      connection.off('ArticleDeleted', handleArticleDeleted)
      connection.off('CommentCreated', handleCommentCreated)
      connection.off('CommentAdded', handleCommentCreated)
      connection.off('FriendRequestReceived', handleFriendRequest)
      connection.off('FriendRequestAccepted', handleFriendAccepted)
      connection.off('ReceiveMessage', handleMessageReceived)
      connection.off('MessageReceived', handleMessageReceived)
      connection.off('NotificationReceived', handleGenericNotification)
      connection.stop().catch(() => undefined)
    }
  }, [enabled])

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })))
    await markAllNotificationsRead()
  }, [])

  const markOneRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item)),
    )
    await markNotificationRead(id)
  }, [])

  return {
    notifications,
    connectionStatus,
    markAllRead,
    markOneRead,
  }
}
