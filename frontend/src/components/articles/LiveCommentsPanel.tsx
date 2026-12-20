import { useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  AlertCircle,
  Check,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import type { CommentDto } from '@/api/commentsApi'
import type { SignalRConnectionStatus } from '@/hooks/useArticleCommentsHub'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

interface LiveCommentsPanelProps {
  comments: CommentDto[]
  isLoading: boolean
  error: string | null
  connectionStatus: SignalRConnectionStatus
  currentUserId: number
  isAdmin: boolean
  isModerator: boolean
  onClose: () => void
  onRetry: () => void
  onCreateComment: (content: string) => Promise<void>
  onUpdateComment: (commentId: number, content: string) => Promise<void>
  onDeleteComment: (commentId: number) => Promise<void>
}

const MAX_COMMENT_LENGTH = 2000

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U'
  )
}

function formatRelativeTime(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime()
  if (Number.isNaN(timestamp)) return isoDate

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSeconds < 60) return 'just now'

  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return `${diffMinutes}m ago`

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `${diffHours}h ago`

  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 30) return `${diffDays}d ago`

  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function ConnectionStatusPill({ status }: { status: SignalRConnectionStatus }) {
  const meta = {
    Connected: { label: 'Live', dotClass: 'bg-emerald-500' },
    Reconnecting: { label: 'Reconnecting', dotClass: 'bg-amber-500' },
    Disconnected: { label: 'Offline', dotClass: 'bg-zinc-400' },
  }[status]

  return (
    <span
      title={`SignalR status: ${status}`}
      className="inline-flex items-center gap-1.5 rounded-sm border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
    >
      <span className={cn('size-1.5 rounded-full', meta.dotClass)} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  )
}

function CommentsSkeleton() {
  return (
    <div aria-label="Loading comments" className="divide-y divide-zinc-200 dark:divide-zinc-800">
      {Array.from({ length: 3 }).map((_, idx) => (
        <div key={idx} className="space-y-2 p-3.5">
          <div className="flex items-center gap-2">
            <Skeleton className="size-6 rounded-sm" />
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="ml-auto h-3 w-12" />
          </div>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
        </div>
      ))}
    </div>
  )
}

export function LiveCommentsPanel({
  comments,
  isLoading,
  error,
  connectionStatus,
  currentUserId,
  isAdmin,
  isModerator,
  onClose,
  onRetry,
  onCreateComment,
  onUpdateComment,
  onDeleteComment,
}: LiveCommentsPanelProps) {
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [mutationError, setMutationError] = useState<string | null>(null)

  const submitNewComment = async () => {
    const trimmed = draft.trim()
    if (!trimmed) {
      setDraftError('Comment cannot be empty.')
      return
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      setDraftError(`Comment must be ${MAX_COMMENT_LENGTH} characters or fewer.`)
      return
    }

    setDraftError(null)
    setMutationError(null)
    setIsSubmitting(true)
    try {
      await onCreateComment(trimmed)
      setDraft('')
    } catch (err) {
      setMutationError(
        err instanceof Error ? err.message : 'Failed to post comment. Please try again.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitNewComment()
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (!isSubmitting) {
        void submitNewComment()
      }
    }
  }

  const startEditing = (comment: CommentDto) => {
    setEditingId(comment.id)
    setEditDraft(comment.content)
    setEditError(null)
    setMutationError(null)
  }

  const cancelEditing = () => {
    setEditingId(null)
    setEditDraft('')
    setEditError(null)
  }

  const saveEdit = async (commentId: number) => {
    const trimmed = editDraft.trim()
    if (!trimmed) {
      setEditError('Comment cannot be empty.')
      return
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      setEditError(`Comment must be ${MAX_COMMENT_LENGTH} characters or fewer.`)
      return
    }

    setEditError(null)
    setIsSavingEdit(true)
    try {
      await onUpdateComment(commentId, trimmed)
      setEditingId(null)
      setEditDraft('')
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update comment.')
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleDelete = async (commentId: number) => {
    setMutationError(null)
    setDeletingId(commentId)
    try {
      await onDeleteComment(commentId)
      if (editingId === commentId) {
        cancelEditing()
      }
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Failed to delete comment.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <aside
      aria-label="Live Discussion"
      className="flex h-full min-h-0 w-full flex-col bg-white dark:bg-zinc-950"
    >
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3.5 dark:border-zinc-800">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Live Discussion
          </h2>
          <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-mono text-[11px] font-normal">
            {comments.length}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <ConnectionStatusPill status={connectionStatus} />
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Close Live Discussion"
          >
            <X />
          </Button>
        </div>
      </div>

      {/* Scrollable Comment Stream */}
      <ScrollArea className="min-h-0 flex-1">
        {error && (
          <div className="p-3">
            <Alert variant="destructive" className="flex-col items-start gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <AlertDescription>{error}</AlertDescription>
              </div>
              <Button variant="outline" size="xs" onClick={onRetry}>
                <RotateCcw />
                Retry
              </Button>
            </Alert>
          </div>
        )}

        {isLoading ? (
          <CommentsSkeleton />
        ) : comments.length > 0 ? (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {comments.map((comment) => {
              const canEditComment = isAdmin || comment.authorId === currentUserId
              const canDeleteComment = isAdmin || isModerator || comment.authorId === currentUserId
              const isEditing = editingId === comment.id
              const isDeleting = deletingId === comment.id

              return (
                <li key={comment.id} className="px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar size="sm" className="rounded-sm">
                        {comment.authorAvatarUrl ? (
                          <AvatarImage
                            src={comment.authorAvatarUrl}
                            alt={comment.authorUsername}
                          />
                        ) : null}
                        <AvatarFallback className="rounded-sm bg-zinc-200 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                          {getInitials(comment.authorUsername)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {comment.authorUsername}
                        </p>
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                          <time
                            dateTime={comment.createdAtUtc}
                            title={new Date(comment.createdAtUtc).toLocaleString()}
                          >
                            {formatRelativeTime(comment.createdAtUtc)}
                          </time>
                          {comment.updatedAtUtc && <span>(edited)</span>}
                        </div>
                      </div>
                    </div>

                    {(canEditComment || canDeleteComment) && !isEditing && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        {canEditComment && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => startEditing(comment)}
                            aria-label="Edit comment"
                            className="text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            <Pencil />
                          </Button>
                        )}
                        {canDeleteComment && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={isDeleting}
                            onClick={() => handleDelete(comment.id)}
                            aria-label="Delete comment"
                            className="text-zinc-400 hover:text-destructive"
                          >
                            {isDeleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="mt-2.5 flex flex-col gap-2">
                      <Textarea
                        value={editDraft}
                        onChange={(e) => {
                          setEditDraft(e.target.value)
                          if (editError) setEditError(null)
                        }}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault()
                            if (!isSavingEdit) void saveEdit(comment.id)
                          } else if (e.key === 'Escape') {
                            cancelEditing()
                          }
                        }}
                        disabled={isSavingEdit}
                        rows={3}
                        aria-label="Edit comment body"
                        aria-invalid={Boolean(editError)}
                      />
                      {editError && <p className="text-xs text-destructive">{editError}</p>}
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={isSavingEdit}
                          onClick={cancelEditing}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="xs"
                          disabled={isSavingEdit}
                          onClick={() => void saveEdit(comment.id)}
                        >
                          {isSavingEdit ? <Loader2 className="animate-spin" /> : <Check />}
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm leading-5 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                      {comment.content}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        ) : !error ? (
          <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <span className="flex size-9 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
              <MessageSquare className="size-4" />
            </span>
            <p className="mt-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No comments yet
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Start the discussion below. Updates stream live via SignalR.
            </p>
          </div>
        ) : null}
      </ScrollArea>

      {/* Sticky Comment Composer */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="shrink-0 border-t border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40"
      >
        {mutationError && (
          <p role="alert" className="mb-2 text-xs text-destructive">
            {mutationError}
          </p>
        )}

        <Textarea
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            if (draftError) setDraftError(null)
          }}
          onKeyDown={handleComposerKeyDown}
          placeholder="Add a comment..."
          rows={3}
          disabled={isSubmitting}
          aria-label="New comment"
          aria-invalid={Boolean(draftError)}
          aria-describedby={draftError ? 'comment-composer-error' : 'comment-composer-hint'}
          className="min-h-18 resize-none bg-white dark:bg-zinc-950"
        />

        {draftError && (
          <p id="comment-composer-error" className="mt-1.5 text-xs text-destructive">
            {draftError}
          </p>
        )}

        <div className="mt-2 flex items-center justify-between gap-2">
          <span id="comment-composer-hint" className="font-mono text-[10px] text-zinc-400">
            Ctrl/⌘ + Enter to post
          </span>
          <Button type="submit" size="xs" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Send />}
            <span>{isSubmitting ? 'Posting...' : 'Post'}</span>
          </Button>
        </div>
      </form>
    </aside>
  )
}
