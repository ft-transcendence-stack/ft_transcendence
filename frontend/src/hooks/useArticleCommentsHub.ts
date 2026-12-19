import { useEffect, useRef, useState } from 'react'
import type { CommentDto } from '@/api/commentsApi'
import { createWorkspaceHub } from '@/lib/workspaceHub'

export type SignalRConnectionStatus = 'Connected' | 'Reconnecting' | 'Disconnected'

interface UseArticleCommentsHubOptions {
  articleId: number
  enabled?: boolean
  onCommentCreated?: (comment: CommentDto) => void
  onCommentUpdated?: (comment: CommentDto) => void
  onCommentDeleted?: (commentId: number) => void
  onReconnected?: () => void
}

export function useArticleCommentsHub({
  articleId,
  enabled = true,
  onCommentCreated,
  onCommentUpdated,
  onCommentDeleted,
  onReconnected,
}: UseArticleCommentsHubOptions): { connectionStatus: SignalRConnectionStatus } {
  const [connectionStatus, setConnectionStatus] =
    useState<SignalRConnectionStatus>('Disconnected')

  const onCreatedRef = useRef(onCommentCreated)
  const onUpdatedRef = useRef(onCommentUpdated)
  const onDeletedRef = useRef(onCommentDeleted)
  const onReconnectedRef = useRef(onReconnected)

  useEffect(() => {
    onCreatedRef.current = onCommentCreated
    onUpdatedRef.current = onCommentUpdated
    onDeletedRef.current = onCommentDeleted
    onReconnectedRef.current = onReconnected
  })

  useEffect(() => {
    if (!enabled || !Number.isInteger(articleId) || articleId <= 0) {
      return
    }

    const controller = new AbortController()
    const roomId = String(articleId)

    const { connection, start } = createWorkspaceHub('/hub/notifications', controller.signal)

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

    connection.on('CommentAdded', handleIncomingComment)
    connection.on('CommentUpdated', handleUpdatedComment)
    connection.on('CommentDeleted', handleDeletedComment)

    connection.onreconnecting(() => {
      if (!controller.signal.aborted) {
        setConnectionStatus('Reconnecting')
      }
    })

    connection.onreconnected(() => {
      if (!controller.signal.aborted) {
        setConnectionStatus('Connected')
        void connection.invoke('JoinArticleRoom', roomId).then(() => {
          if (!controller.signal.aborted) onReconnectedRef.current?.()
        }).catch(() => {
          if (!controller.signal.aborted) setConnectionStatus('Disconnected')
        })
      }
    })

    connection.onclose(() => {
      if (!controller.signal.aborted) {
        setConnectionStatus('Disconnected')
      }
    })

    void start()
      .then(async () => {
        if (controller.signal.aborted) return
        setConnectionStatus('Connected')
        try {
          await connection.invoke('JoinArticleRoom', roomId)
        } catch {
          // Hub may not have room handler in older versions
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setConnectionStatus('Disconnected')
        }
      })

    return () => {
      controller.abort()
      connection.off('CommentAdded', handleIncomingComment)
      connection.off('CommentUpdated', handleUpdatedComment)
      connection.off('CommentDeleted', handleDeletedComment)

      // SignalR removes the connection from its article rooms on disconnect.
      void connection.stop().catch(() => undefined)
    }
  }, [articleId, enabled])

  return { connectionStatus }
}
