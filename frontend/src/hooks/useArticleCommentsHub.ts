import { useEffect, useRef, useState } from 'react'
import {
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr'
import { getStoredToken } from '@/api/authApi'
import type { CommentDto } from '@/api/commentsApi'

export type SignalRConnectionStatus = 'Connected' | 'Reconnecting' | 'Disconnected'

interface UseArticleCommentsHubOptions {
  articleId: number
  enabled?: boolean
  onCommentCreated?: (comment: CommentDto) => void
  onCommentUpdated?: (comment: CommentDto) => void
  onCommentDeleted?: (commentId: number) => void
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

const NOTIFICATION_HUB_URL = `${API_BASE_URL}/hub/notifications`

export function useArticleCommentsHub({
  articleId,
  enabled = true,
  onCommentCreated,
  onCommentUpdated,
  onCommentDeleted,
}: UseArticleCommentsHubOptions): { connectionStatus: SignalRConnectionStatus } {
  const [connectionStatus, setConnectionStatus] =
    useState<SignalRConnectionStatus>('Disconnected')

  const onCreatedRef = useRef(onCommentCreated)
  const onUpdatedRef = useRef(onCommentUpdated)
  const onDeletedRef = useRef(onCommentDeleted)

  useEffect(() => {
    onCreatedRef.current = onCommentCreated
    onUpdatedRef.current = onCommentUpdated
    onDeletedRef.current = onCommentDeleted
  })

  useEffect(() => {
    if (!enabled || !Number.isInteger(articleId) || articleId <= 0) {
      return
    }

    let isDisposed = false
    const roomId = String(articleId)

    const connection = new HubConnectionBuilder()
      .withUrl(NOTIFICATION_HUB_URL, {
        accessTokenFactory: () => getStoredToken() ?? '',
      })
      .withAutomaticReconnect()
      .configureLogging(import.meta.env.DEV ? LogLevel.None : LogLevel.Warning)
      .build()

    const handleIncomingComment = (comment: CommentDto) => {
      if (comment && Number(comment.articleId) === articleId) {
        onCreatedRef.current?.(comment)
      }
    }

    const handleUpdatedComment = (comment: CommentDto) => {
      if (comment && Number(comment.articleId) === articleId) {
        onUpdatedRef.current?.(comment)
      }
    }

    const handleDeletedComment = (payload: number | { id?: number; commentId?: number }) => {
      const deletedId =
        typeof payload === 'number'
          ? payload
          : typeof payload?.commentId === 'number'
            ? payload.commentId
            : typeof payload?.id === 'number'
              ? payload.id
              : null
      if (deletedId !== null) {
        onDeletedRef.current?.(deletedId)
      }
    }

    connection.on('CommentCreated', handleIncomingComment)
    connection.on('ReceiveComment', handleIncomingComment)
    connection.on('CommentUpdated', handleUpdatedComment)
    connection.on('CommentDeleted', handleDeletedComment)

    connection.onreconnecting(() => {
      if (!isDisposed) {
        setConnectionStatus('Reconnecting')
      }
    })

    connection.onreconnected(() => {
      if (!isDisposed) {
        setConnectionStatus('Connected')
        connection.invoke('JoinArticleRoom', roomId).catch(() => {
          // Ignore transient room re-join errors
        })
      }
    })

    connection.onclose(() => {
      if (!isDisposed) {
        setConnectionStatus('Disconnected')
      }
    })

    connection
      .start()
      .then(async () => {
        if (isDisposed) return
        setConnectionStatus('Connected')
        try {
          await connection.invoke('JoinArticleRoom', roomId)
        } catch {
          // Hub may not have room handler in older versions
        }
      })
      .catch(() => {
        if (!isDisposed) {
          setConnectionStatus('Disconnected')
        }
      })

    return () => {
      isDisposed = true
      connection.off('CommentCreated', handleIncomingComment)
      connection.off('ReceiveComment', handleIncomingComment)
      connection.off('CommentUpdated', handleUpdatedComment)
      connection.off('CommentDeleted', handleDeletedComment)

      if (connection.state === HubConnectionState.Connected) {
        connection
          .invoke('LeaveArticleRoom', roomId)
          .catch(() => undefined)
          .finally(() => {
            connection.stop().catch(() => undefined)
          })
      } else {
        connection.stop().catch(() => undefined)
      }
    }
  }, [articleId, enabled])

  return { connectionStatus }
}
