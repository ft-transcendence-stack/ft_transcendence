import { useCallback, useEffect, useState } from 'react'
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { getStoredToken } from '@/api/authApi'
import { API_BASE_URL } from '@/api/config'
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  normalizeNotification,
  type AppNotificationDto,
} from '@/api/notificationsApi'
import {
  ARTICLES_CHANGED_EVENT,
  CHAT_UNREAD_CHANGED_EVENT,
  emitWorkspaceEvent,
  FRIENDS_CHANGED_EVENT,
} from '@/lib/events'

export function useLiveNotifications(enabled = true) {
  const [notifications, setNotifications] = useState<AppNotificationDto[]>([])
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting' | 'offline'>('offline')

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()
    const refreshInbox = async () => {
      try {
        const items = await fetchNotifications(controller.signal)
        if (!controller.signal.aborted) setNotifications(items)
      } catch {
        // Keep the current inbox during a transient network error.
      }
    }

    const connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE_URL}/hub/notifications`, {
        accessTokenFactory: () => getStoredToken() ?? '',
      })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()

    connection.on('NotificationReceived', (raw: Parameters<typeof normalizeNotification>[0]) => {
      const item = normalizeNotification(raw)
      setNotifications((previous) =>
        previous.some((notification) => notification.id === item.id) ? previous : [item, ...previous].slice(0, 50),
      )
      if (item.type === 'chat') {
        emitWorkspaceEvent(CHAT_UNREAD_CHANGED_EVENT)
      } else if (item.type === 'friend-request') {
        emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      } else if (item.type === 'create' || item.type === 'update' || item.type === 'delete') {
        emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
      }
    })
    connection.on('NewChatMessage', () => {
      emitWorkspaceEvent(CHAT_UNREAD_CHANGED_EVENT)
    })
    connection.on('ArticleCreated', () => {
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    })
    connection.on('ArticleUpdated', () => {
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    })
    connection.on('ArticleStatusChanged', () => {
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    })
    connection.on('ArticleDeleted', () => {
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    })
    connection.on('NotificationRead', ({ id }: { id: number }) => {
      setNotifications((items) => items.map((item) => item.id === String(id) ? { ...item, read: true } : item))
    })
    connection.on('AllNotificationsRead', () => void refreshInbox())
    connection.on('NotificationDeleted', ({ id }: { id: number }) => {
      setNotifications((items) => items.filter((item) => item.id !== String(id)))
    })
    connection.onreconnecting(() => {
      if (!controller.signal.aborted) setConnectionStatus('reconnecting')
    })
    connection.onreconnected(() => {
      if (!controller.signal.aborted) setConnectionStatus('connected')
      void refreshInbox()
      emitWorkspaceEvent(CHAT_UNREAD_CHANGED_EVENT)
      emitWorkspaceEvent(FRIENDS_CHANGED_EVENT)
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    })
    connection.onclose(() => {
      if (!controller.signal.aborted) setConnectionStatus('offline')
    })
    void connection.start().then(() => {
      if (!controller.signal.aborted) setConnectionStatus('connected')
    }).catch(() => {
      if (!controller.signal.aborted) setConnectionStatus('offline')
    }).finally(() => {
      if (!controller.signal.aborted) void refreshInbox()
    })

    return () => {
      controller.abort()
      void connection.stop().catch(() => undefined)
    }
  }, [enabled])

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead()
    setNotifications(await fetchNotifications())
  }, [])

  const markOneRead = useCallback(async (id: string) => {
    await markNotificationRead(id)
    setNotifications((items) => items.map((item) => item.id === id ? { ...item, read: true } : item))
  }, [])

  return { notifications, connectionStatus, markAllRead, markOneRead }
}
