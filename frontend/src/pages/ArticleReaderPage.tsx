import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileX2,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
} from 'lucide-react'
import {
  deleteAttachment,
  downloadAttachment,
  exportArticle,
  fetchArticleById,
  type ArticleAttachmentDto,
  type ArticleDetailDto,
  type ArticleExportFormat,
} from '@/api/articlesApi'
import { ApiError } from '@/api/authApi'
import {
  createArticleComment,
  deleteArticleComment,
  fetchArticleComments,
  updateArticleComment,
  type CommentDto,
} from '@/api/commentsApi'
import { ArticleAttachmentsStrip } from '@/components/articles/ArticleAttachmentsStrip'
import { LiveCommentsPanel } from '@/components/articles/LiveCommentsPanel'
import { MarkdownRenderer } from '@/components/articles/MarkdownRenderer'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'
import { useArticleCommentsHub } from '@/hooks/useArticleCommentsHub'
import { cn } from '@/lib/utils'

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

function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function ArticleReaderSkeleton() {
  return (
    <div aria-label="Loading article" className="mx-auto w-full max-w-3xl space-y-6">
      <div className="flex items-center gap-2">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-3.5 w-36" />
      </div>

      <div className="space-y-3 border-b border-zinc-200 pb-5 dark:border-zinc-800">
        <Skeleton className="h-7 w-4/5" />
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton className="size-6 rounded-sm" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="flex items-center gap-1.5 pt-1">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-14" />
        </div>
      </div>

      <div className="space-y-3">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
      </div>

      <div className="overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
        <Skeleton className="h-8 w-full rounded-none" />
        <div className="space-y-2 p-3">
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3.5 w-2/5" />
        </div>
      </div>

      <div className="overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
        <Skeleton className="h-9 w-full rounded-none" />
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          <div className="flex items-center justify-between p-3.5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-6 w-20" />
          </div>
          <div className="flex items-center justify-between p-3.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-6 w-20" />
          </div>
        </div>
      </div>
    </div>
  )
}

export function ArticleReaderPage() {
  const { id: rawId } = useParams<{ id: string }>()
  const { user } = useAuth()

  const articleId = useMemo(() => {
    if (!rawId || !/^\d+$/.test(rawId)) return -1
    return Number.parseInt(rawId, 10)
  }, [rawId])

  const [articleRetryNonce, setArticleRetryNonce] = useState(0)
  const [commentsRetryNonce, setCommentsRetryNonce] = useState(0)
  const [commentsOpen, setCommentsOpen] = useState(true)
  const [unreadCount, setUnreadCount] = useState(0)
  const [exportingFormat, setExportingFormat] = useState<ArticleExportFormat | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  // Article fetch state (derived loading avoids sync setState in effect)
  const articleQueryKey = `${articleId}:${articleRetryNonce}`
  const [articleState, setArticleState] = useState<{
    key: string
    data: ArticleDetailDto | null
    error: string | null
    statusCode: number | null
  }>({
    key: '',
    data: null,
    error: null,
    statusCode: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    fetchArticleById(articleId, controller.signal)
      .then((data) => {
        setArticleState({ key: articleQueryKey, data, error: null, statusCode: 200 })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (err instanceof ApiError) {
          setArticleState({
            key: articleQueryKey,
            data: null,
            error: err.message,
            statusCode: err.status,
          })
        } else {
          setArticleState({
            key: articleQueryKey,
            data: null,
            error: 'Unable to load article. Please try again.',
            statusCode: null,
          })
        }
      })

    return () => controller.abort()
  }, [articleId, articleQueryKey])

  const isArticleLoading = articleState.key !== articleQueryKey
  const article = articleState.key === articleQueryKey ? articleState.data : null
  const articleError = articleState.key === articleQueryKey ? articleState.error : null
  const isNotFound = articleState.key === articleQueryKey && articleState.statusCode === 404

  // Comments fetch state
  const commentsQueryKey = `${articleId}:${commentsRetryNonce}`
  const [commentsState, setCommentsState] = useState<{
    key: string
    items: CommentDto[]
    error: string | null
  }>({
    key: '',
    items: [],
    error: null,
  })

  useEffect(() => {
    if (articleId <= 0) return
    const controller = new AbortController()
    fetchArticleComments(articleId, controller.signal)
      .then((items) => {
        setCommentsState({ key: commentsQueryKey, items, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message =
          err instanceof ApiError ? err.message : 'Failed to load comments.'
        setCommentsState({ key: commentsQueryKey, items: [], error: message })
      })

    return () => controller.abort()
  }, [articleId, commentsQueryKey])

  const isCommentsLoading = articleId > 0 && commentsState.key !== commentsQueryKey
  const comments = commentsState.key === commentsQueryKey ? commentsState.items : []
  const commentsError = commentsState.key === commentsQueryKey ? commentsState.error : null

  const currentUserId = user?.id ?? 0
  const isAdmin = user?.role === 'Admin'

  // Deduplicated SignalR comment merge handlers
  const handleSignalRCommentCreated = useCallback(
    (incoming: CommentDto) => {
      setCommentsState((prev) => {
        if (prev.key !== commentsQueryKey) return prev
        if (prev.items.some((item) => item.id === incoming.id)) {
          return prev
        }
        return { ...prev, items: [...prev.items, incoming] }
      })

      if (!commentsOpen && incoming.authorId !== currentUserId) {
        setUnreadCount((count) => count + 1)
      }
    },
    [commentsOpen, commentsQueryKey, currentUserId],
  )

  const handleSignalRCommentUpdated = useCallback(
    (updated: CommentDto) => {
      setCommentsState((prev) => {
        if (prev.key !== commentsQueryKey) return prev
        return {
          ...prev,
          items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
        }
      })
    },
    [commentsQueryKey],
  )

  const handleSignalRCommentDeleted = useCallback(
    (deletedId: number) => {
      setCommentsState((prev) => {
        if (prev.key !== commentsQueryKey) return prev
        return {
          ...prev,
          items: prev.items.filter((item) => item.id !== deletedId),
        }
      })
    },
    [commentsQueryKey],
  )

  const { connectionStatus } = useArticleCommentsHub({
    articleId,
    enabled: Boolean(article),
    onCommentCreated: handleSignalRCommentCreated,
    onCommentUpdated: handleSignalRCommentUpdated,
    onCommentDeleted: handleSignalRCommentDeleted,
    onReconnected: () => setCommentsRetryNonce((value) => value + 1),
  })

  const handleToggleComments = () => {
    setCommentsOpen((open) => {
      const next = !open
      if (next) setUnreadCount(0)
      return next
    })
  }

  const handleExport = async (format: ArticleExportFormat) => {
    if (!article) return
    setExportError(null)
    setExportingFormat(format)
    try {
      await exportArticle(article, format)
    } catch {
      setExportError(`Failed to export article as ${format.toUpperCase()}.`)
    } finally {
      setExportingFormat(null)
    }
  }

  const handleDownloadAttachment = async (attachment: ArticleAttachmentDto) => {
    if (!article) return
    await downloadAttachment(article.id, attachment)
  }

  const handleDeleteAttachment = async (attachmentId: number) => {
    if (!article) return
    await deleteAttachment(article.id, attachmentId)
    setArticleState((prev) => {
      if (prev.key !== articleQueryKey || !prev.data) return prev
      return {
        ...prev,
        data: {
          ...prev.data,
          attachments: prev.data.attachments.filter((item) => item.id !== attachmentId),
        },
      }
    })
  }

  const handleCreateComment = async (content: string) => {
    const created = await createArticleComment(
      articleId,
      { content },
      user
        ? { id: user.id, username: user.username, avatarUrl: user.avatarUrl }
        : undefined,
    )
    setCommentsState((prev) => {
      if (prev.key !== commentsQueryKey) {
        return { key: commentsQueryKey, items: [created], error: null }
      }
      if (prev.items.some((item) => item.id === created.id)) {
        return prev
      }
      return { ...prev, items: [...prev.items, created] }
    })
  }

  const handleUpdateComment = async (commentId: number, content: string) => {
    const updated = await updateArticleComment(articleId, commentId, { content })
    setCommentsState((prev) => {
      if (prev.key !== commentsQueryKey) return prev
      return {
        ...prev,
        items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
      }
    })
  }

  const handleDeleteComment = async (commentId: number) => {
    await deleteArticleComment(articleId, commentId)
    setCommentsState((prev) => {
      if (prev.key !== commentsQueryKey) return prev
      return {
        ...prev,
        items: prev.items.filter((item) => item.id !== commentId),
      }
    })
  }

  if (isArticleLoading) {
    return <ArticleReaderSkeleton />
  }

  if (isNotFound) {
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center rounded-md border border-zinc-200 bg-white px-6 py-14 text-center dark:border-zinc-800 dark:bg-zinc-950">
        <span className="flex size-10 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
          <FileX2 className="size-5" />
        </span>
        <p className="mt-3 font-mono text-xs text-zinc-400">HTTP 404</p>
        <h1 className="mt-1 text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Article not found
        </h1>
        <p className="mt-1.5 max-w-sm text-xs leading-5 text-zinc-500">
          {articleError ?? 'The requested article does not exist or may have been removed.'}
        </p>
        <Button variant="outline" size="sm" asChild className="mt-5">
          <Link to="/articles">
            <ArrowLeft />
            Back to Knowledge Base
          </Link>
        </Button>
      </section>
    )
  }

  if (articleError || !article) {
    return (
      <section className="mx-auto w-full max-w-3xl space-y-4">
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load article</AlertTitle>
              <AlertDescription>{articleError ?? 'An unexpected error occurred.'}</AlertDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setArticleRetryNonce((n) => n + 1)}
            className="shrink-0"
          >
            <RotateCcw />
            Retry
          </Button>
        </Alert>

        <Button variant="outline" size="sm" asChild>
          <Link to="/articles">
            <ArrowLeft />
            Back to Knowledge Base
          </Link>
        </Button>
      </section>
    )
  }

  const canEditArticle = isAdmin || (article.status === 'Draft' && article.author.id === currentUserId)
  const canManageAttachments = canEditArticle

  const commentsPanelNode = (
    <LiveCommentsPanel
      comments={comments}
      isLoading={isCommentsLoading}
      error={commentsError}
      connectionStatus={connectionStatus}
      currentUserId={currentUserId}
      isAdmin={isAdmin}
      onClose={() => setCommentsOpen(false)}
      onRetry={() => setCommentsRetryNonce((n) => n + 1)}
      onCreateComment={handleCreateComment}
      onUpdateComment={handleUpdateComment}
      onDeleteComment={handleDeleteComment}
    />
  )

  return (
    <div className="flex min-w-0 items-start gap-6">
      {/* Main Article Column */}
      <article className="mx-auto min-w-0 w-full max-w-3xl flex-1">
        {/* Breadcrumb */}
        <nav
          aria-label="Article breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500"
        >
          <Link
            to="/articles"
            className="transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Knowledge Base
          </Link>
          <ChevronRight className="size-3 shrink-0 text-zinc-400" />
          <Link
            to={`/articles?category=${encodeURIComponent(article.category.id)}`}
            className="transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            {article.category.label}
          </Link>
          <ChevronRight className="size-3 shrink-0 text-zinc-400" />
          <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
            {article.title}
          </span>
        </nav>

        {/* Action Header */}
        <header className="mt-4 border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-balance text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  {article.title}
                </h1>
                {article.status !== 'Published' && (
                  <Badge
                    variant="outline"
                    className="h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal uppercase text-zinc-500"
                  >
                    {article.status}
                  </Badge>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-500">
                <div className="flex items-center gap-2">
                  <Avatar size="sm" className="rounded-sm">
                    {article.author.avatarUrl ? (
                      <AvatarImage src={article.author.avatarUrl} alt={article.author.username} />
                    ) : null}
                    <AvatarFallback className="rounded-sm bg-zinc-200 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                      {getInitials(article.author.username)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {article.author.username}
                  </span>
                </div>

                <span
                  className="font-mono text-xs text-zinc-500"
                  title={new Date(article.createdAt).toLocaleString()}
                >
                  Created {formatShortDate(article.createdAt)}
                </span>

                <span
                  className="font-mono text-xs text-zinc-500"
                  title={new Date(article.updatedAt).toLocaleString()}
                >
                  Updated {formatShortDate(article.updatedAt)}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Link
                  to={`/articles?category=${encodeURIComponent(article.category.id)}`}
                  className="inline-flex h-5 items-center rounded-sm border border-zinc-200 bg-zinc-50 px-1.5 text-[11px] font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                >
                  {article.category.label}
                </Link>

                {article.tags.map((tag) => (
                  <Link
                    key={tag}
                    to={`/articles?tag=${encodeURIComponent(tag)}`}
                    className="inline-flex h-5 items-center rounded-sm border border-zinc-200 bg-white px-1.5 font-mono text-[11px] text-zinc-500 transition-colors hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {canEditArticle && (
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/articles/${article.id}/edit`}>
                    <Pencil />
                    Edit
                  </Link>
                </Button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={exportingFormat !== null}>
                    {exportingFormat ? <Loader2 className="animate-spin" /> : <Download />}
                    <span>Export</span>
                    <ChevronDown className="size-3.5 text-zinc-400" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem onSelect={() => void handleExport('markdown')}>
                    <FileCode2 /> Markdown (.md)
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleExport('json')}>
                    <FileJson /> JSON (.json)
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleExport('csv')}>
                    <FileSpreadsheet /> CSV (.csv)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                variant={commentsOpen ? 'secondary' : 'outline'}
                size="sm"
                onClick={handleToggleComments}
                aria-expanded={commentsOpen}
                aria-label="Toggle Live Discussion panel"
                className="relative gap-1.5"
              >
                <MessageSquare />
                <span className="hidden sm:inline">Comments</span>
                <span
                  className={cn(
                    'rounded-sm px-1 font-mono text-[11px]',
                    unreadCount > 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
                  )}
                >
                  {unreadCount > 0 ? `+${unreadCount}` : comments.length}
                </span>
              </Button>
            </div>
          </div>

          {exportError && (
            <p role="alert" className="mt-3 text-xs text-destructive">
              {exportError}
            </p>
          )}
        </header>

        {/* Documentation Body */}
        <div className="pt-6">
          <MarkdownRenderer content={article.content} />
        </div>

        {/* Attachments Strip (FE-008) */}
        <ArticleAttachmentsStrip
          attachments={article.attachments}
          canDelete={canManageAttachments}
          onDownload={handleDownloadAttachment}
          onDelete={handleDeleteAttachment}
        />
      </article>

      {/* Desktop Split-Pane Live Comments Panel (FE-011) */}
      {commentsOpen && (
        <div className="sticky top-0 hidden h-[calc(100dvh-8.5rem)] w-80 shrink-0 overflow-hidden rounded-md border border-zinc-200 lg:block xl:w-96 dark:border-zinc-800">
          {commentsPanelNode}
        </div>
      )}

      {/* Mobile / Tablet Slide-Over Drawer for Live Comments */}
      {commentsOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Live Discussion"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/30"
            aria-label="Close Live Discussion"
            onClick={() => setCommentsOpen(false)}
          />
          <div className="relative z-10 h-full w-full max-w-sm border-l border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            {commentsPanelNode}
          </div>
        </div>
      )}
    </div>
  )
}
