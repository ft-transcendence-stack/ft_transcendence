import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileX2,
  Hash,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import {
  ARTICLE_CATEGORIES,
  archiveArticle,
  createArticle,
  deleteArticle,
  fetchArticleById,
  fetchCategoriesAndTags,
  publishArticle,
  unpublishArticle,
  updateArticle,
  type ArticleAttachmentDto,
  type ArticleCategoryRef,
  type ArticleDetailDto,
  type ArticleStatus,
} from '@/api/articlesApi'
import { ApiError } from '@/api/authApi'
import {
  deleteAttachment as deleteFileAttachment,
  uploadAttachment,
} from '@/api/filesApi'
import {
  AttachmentManager,
  type QueuedFileItem,
  type UploadingFileItem,
} from '@/components/articles/AttachmentManager'
import { MarkdownEditor } from '@/components/articles/MarkdownEditor'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'
import { cn } from '@/lib/utils'

interface EditorFieldErrors {
  title?: string
  category?: string
  content?: string
}

const MAX_TITLE_LENGTH = 200
const MAX_EXCERPT_LENGTH = 240

function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

function validateArticleFields(
  title: string,
  category: string,
  content: string,
): EditorFieldErrors {
  const errors: EditorFieldErrors = {}
  const trimmedTitle = title.trim()

  if (!trimmedTitle) {
    errors.title = 'Article title is required.'
  } else if (trimmedTitle.length > MAX_TITLE_LENGTH) {
    errors.title = `Title must be ${MAX_TITLE_LENGTH} characters or fewer.`
  }

  if (!category.trim()) {
    errors.category = 'Select a category for this article.'
  }

  if (!content.trim()) {
    errors.content = 'Article body content is required.'
  }

  return errors
}

function StatusBadge({ status }: { status: ArticleStatus }) {
  const dotColor = {
    Draft: 'bg-amber-500',
    Published: 'bg-emerald-500',
    Archived: 'bg-zinc-400',
  }[status]

  return (
    <Badge
      variant="outline"
      className="h-5 gap-1.5 rounded-sm px-2 font-mono text-xs font-normal text-zinc-700 dark:text-zinc-300"
    >
      <span className={cn('size-1.5 rounded-full', dotColor)} aria-hidden="true" />
      <span>{status}</span>
    </Badge>
  )
}

function EditorLoadingSkeleton() {
  return (
    <div aria-label="Loading article editor" className="mx-auto w-full max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-5 w-20" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-7 w-20" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-[420px] w-full" />
        </div>
        <div className="space-y-5 lg:border-l lg:border-zinc-200 lg:pl-6 dark:lg:border-zinc-800">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      </div>
    </div>
  )
}

export function ArticleEditorPage() {
  const { id: rawId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()

  const isEditRoute = rawId !== undefined
  const routeArticleId = useMemo(() => {
    if (!isEditRoute) return null
    if (!rawId || !/^\d+$/.test(rawId)) return -1
    return Number.parseInt(rawId, 10)
  }, [isEditRoute, rawId])

  const isAdmin = user?.role === 'Admin'

  const [retryNonce, setRetryNonce] = useState(0)
  const [categories, setCategories] = useState<ArticleCategoryRef[]>([...ARTICLE_CATEGORIES])
  const [availableTags, setAvailableTags] = useState<string[]>([])

  // Fetch categories & existing tags
  useEffect(() => {
    const controller = new AbortController()
    fetchCategoriesAndTags(controller.signal)
      .then((res) => {
        setCategories(res.categories.length ? res.categories : [...ARTICLE_CATEGORIES])
        setAvailableTags(res.tags)
      })
      .catch(() => {
        // Fallback categories remain in place
      })
    return () => controller.abort()
  }, [])

  // Fetch article when editing an existing one
  const fetchKey = isEditRoute ? `${routeArticleId}:${retryNonce}` : 'new'
  const [loadedState, setLoadedState] = useState<{
    key: string
    article: ArticleDetailDto | null
    error: string | null
    statusCode: number | null
  }>({
    key: 'new',
    article: null,
    error: null,
    statusCode: null,
  })

  useEffect(() => {
    if (!isEditRoute || routeArticleId === null) {
      return
    }
    const controller = new AbortController()
    fetchArticleById(routeArticleId, controller.signal)
      .then((data) => {
        setLoadedState({ key: fetchKey, article: data, error: null, statusCode: 200 })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (err instanceof ApiError) {
          setLoadedState({
            key: fetchKey,
            article: null,
            error: err.message,
            statusCode: err.status,
          })
        } else {
          setLoadedState({
            key: fetchKey,
            article: null,
            error: 'Unable to load article for editing.',
            statusCode: null,
          })
        }
      })

    return () => controller.abort()
  }, [fetchKey, isEditRoute, routeArticleId])

  const isLoadingExisting = isEditRoute && loadedState.key !== fetchKey
  const loadError = isEditRoute && loadedState.key === fetchKey ? loadedState.error : null
  const isNotFound = isEditRoute && loadedState.key === fetchKey && loadedState.statusCode === 404

  // Form state hydrated cleanly on route/data change (no sync setState in effect)
  const [hydratedKey, setHydratedKey] = useState<string>('new')
  const [savedArticleId, setSavedArticleId] = useState<number | null>(null)
  const [status, setStatus] = useState<ArticleStatus>('Draft')
  const canManageArticles = isAdmin || Boolean(
    user && (!isEditRoute || (loadedState.article?.author.id === user.id && status === 'Draft')),
  )
  const [title, setTitle] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [content, setContent] = useState('')
  const [category, setCategory] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [attachments, setAttachments] = useState<ArticleAttachmentDto[]>([])
  const [queuedFiles, setQueuedFiles] = useState<QueuedFileItem[]>([])
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFileItem[]>([])
  const [fieldErrors, setFieldErrors] = useState<EditorFieldErrors>({})
  const [actionError, setActionError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<
    'save' | 'publish' | 'unpublish' | 'archive' | 'delete' | null
  >(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  const queuedObjectUrlsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const urls = queuedObjectUrlsRef.current
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url)
      }
      urls.clear()
    }
  }, [])

  if (isEditRoute && loadedState.key === fetchKey && loadedState.article && hydratedKey !== fetchKey) {
    const doc = loadedState.article
    setHydratedKey(fetchKey)
    setSavedArticleId(doc.id)
    setStatus(doc.status)
    setTitle(doc.title)
    setExcerpt(doc.excerpt)
    setContent(doc.content)
    setCategory(doc.category.id)
    setTags(doc.tags)
    setAttachments(doc.attachments)
    setFieldErrors({})
    setActionError(null)
    setStatusMessage(null)
  } else if (!isEditRoute && hydratedKey !== 'new') {
    setHydratedKey('new')
    setSavedArticleId(null)
    setStatus('Draft')
    setTitle('')
    setExcerpt('')
    setContent('')
    setCategory('')
    setTags([])
    setTagInput('')
    setAttachments([])
    setQueuedFiles([])
    setFieldErrors({})
    setActionError(null)
    setStatusMessage(null)
  }

  const isBusy = busyAction !== null || uploadingFiles.length > 0
  const isReadOnly = !canManageArticles || isBusy

  const filteredTagSuggestions = useMemo(() => {
    const query = tagInput.trim().toLowerCase()
    return availableTags
      .filter((tag) => !tags.includes(tag))
      .filter((tag) => (query ? tag.includes(query) : true))
      .slice(0, 8)
  }, [availableTags, tagInput, tags])

  const addTag = (raw: string) => {
    const normalized = normalizeTag(raw)
    if (!normalized) return
    if (!tags.includes(normalized)) {
      setTags((prev) => [...prev, normalized])
    }
    if (!availableTags.includes(normalized)) {
      setAvailableTags((prev) => [...prev, normalized].sort((a, b) => a.localeCompare(b)))
    }
    setTagInput('')
  }

  const removeTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((item) => item !== tagToRemove))
  }

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addTag(tagInput)
    } else if (event.key === 'Backspace' && !tagInput && tags.length > 0) {
      removeTag(tags[tags.length - 1])
    }
  }

  const uploadFilesForArticle = async (targetArticleId: number, files: File[]) => {
    for (const file of files) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      setUploadingFiles((prev) => [
        ...prev,
        {
          localId,
          fileName: file.name,
          fileSizeBytes: file.size,
          progress: 0,
        },
      ])

      try {
        const uploaded = await uploadAttachment(targetArticleId, file, (percent) => {
          setUploadingFiles((prev) =>
            prev.map((item) => (item.localId === localId ? { ...item, progress: percent } : item)),
          )
        })
        setAttachments((prev) => [...prev, uploaded])
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : `Failed to upload "${file.name}".`
        setActionError(message)
      } finally {
        setUploadingFiles((prev) => prev.filter((item) => item.localId !== localId))
      }
    }
  }

  const handleFilesAccepted = (files: File[]) => {
    setActionError(null)
    if (savedArticleId !== null) {
      void uploadFilesForArticle(savedArticleId, files)
      return
    }

    const nextQueued: QueuedFileItem[] = files.map((file) => {
      let thumbnailUrl: string | undefined
      if (file.type.startsWith('image/')) {
        thumbnailUrl = URL.createObjectURL(file)
        queuedObjectUrlsRef.current.add(thumbnailUrl)
      }
      return {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        thumbnailUrl,
      }
    })
    setQueuedFiles((prev) => [...prev, ...nextQueued])
  }

  const handleRemoveQueuedFile = (localId: string) => {
    setQueuedFiles((prev) => {
      const target = prev.find((item) => item.localId === localId)
      if (target?.thumbnailUrl) {
        URL.revokeObjectURL(target.thumbnailUrl)
        queuedObjectUrlsRef.current.delete(target.thumbnailUrl)
      }
      return prev.filter((item) => item.localId !== localId)
    })
  }

  const handleDeleteAttachment = async (attachmentId: number) => {
    await deleteFileAttachment(attachmentId, savedArticleId ?? undefined)
    setAttachments((prev) => prev.filter((item) => item.id !== attachmentId))
  }

  const persistArticle = async (
    desiredStatus: ArticleStatus,
    action: 'save' | 'publish',
  ) => {
    if (!canManageArticles || (desiredStatus !== 'Draft' && !isAdmin)) return
    setActionError(null)
    setStatusMessage(null)

    const errors = validateArticleFields(title, category, content)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      return
    }

    setBusyAction(action)
    try {
      let saved: ArticleDetailDto

      if (savedArticleId === null) {
        saved = await createArticle(
          {
            title: title.trim(),
            excerpt: excerpt.trim() || undefined,
            content,
            category,
            tags,
            status: desiredStatus,
            authorId: user?.id ?? 1,
          },
          user
            ? { id: user.id, username: user.username, avatarUrl: user.avatarUrl }
            : undefined,
        )

        if (desiredStatus === 'Published' && saved.status !== 'Published') {
          saved = await publishArticle(saved.id)
        }

        setSavedArticleId(saved.id)
        setStatus(saved.status)

        if (queuedFiles.length > 0) {
          const filesToUpload = queuedFiles.map((item) => item.file)
          for (const item of queuedFiles) {
            if (item.thumbnailUrl) {
              URL.revokeObjectURL(item.thumbnailUrl)
              queuedObjectUrlsRef.current.delete(item.thumbnailUrl)
            }
          }
          setQueuedFiles([])
          await uploadFilesForArticle(saved.id, filesToUpload)
        }

        setStatusMessage(
          desiredStatus === 'Published'
            ? `Article #${saved.id} published.`
            : `Draft #${saved.id} saved.`,
        )
        navigate(`/articles/${saved.id}/edit`, { replace: true })
      } else {
        saved = await updateArticle(savedArticleId, {
          title: title.trim(),
          excerpt: excerpt.trim() || undefined,
          content,
          category,
          tags,
          status: desiredStatus,
        })

        if (desiredStatus === 'Published' && saved.status !== 'Published') {
          saved = await publishArticle(saved.id)
        }

        setStatus(saved.status)
        setStatusMessage(
          desiredStatus === 'Published' ? 'Article published.' : 'Draft saved.',
        )
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Failed to save article. Please try again.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleUnpublish = async () => {
    if (!isAdmin || savedArticleId === null) return
    setActionError(null)
    setStatusMessage(null)
    setBusyAction('unpublish')
    try {
      const updated = await unpublishArticle(savedArticleId)
      setStatus(updated.status)
      setStatusMessage('Article moved back to Draft.')
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to unpublish article.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleArchive = async () => {
    if (!isAdmin || savedArticleId === null) return
    setActionError(null)
    setStatusMessage(null)
    setBusyAction('archive')
    try {
      const updated = await archiveArticle(savedArticleId)
      setStatus(updated.status)
      setStatusMessage('Article archived.')
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to archive article.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!isAdmin || savedArticleId === null) return
    setActionError(null)
    setBusyAction('delete')
    try {
      await deleteArticle(savedArticleId)
      setDeleteDialogOpen(false)
      navigate('/articles', { replace: true })
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to delete article.',
      )
      setDeleteDialogOpen(false)
    } finally {
      setBusyAction(null)
    }
  }

  if (isLoadingExisting) {
    return <EditorLoadingSkeleton />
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
          {loadError ?? 'The article you tried to edit does not exist or was deleted.'}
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

  if (loadError) {
    return (
      <section className="mx-auto w-full max-w-3xl space-y-4">
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load article</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRetryNonce((n) => n + 1)}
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

  const categoryOptions = categories.some((item) => item.id === category) || !category
    ? categories
    : [...categories, { id: category, label: category }]

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Button variant="outline" size="sm" asChild>
            <Link to="/articles">
              <ArrowLeft />
              <span>Knowledge Base</span>
            </Link>
          </Button>

          {savedArticleId !== null && (
            <Button variant="ghost" size="sm" asChild className="text-zinc-500">
              <Link to={`/articles/${savedArticleId}`}>
                <ExternalLink />
                <span>View Article</span>
              </Link>
            </Button>
          )}

          <StatusBadge status={status} />

          {savedArticleId !== null && (
            <span className="font-mono text-xs text-zinc-400">#{savedArticleId}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={isReadOnly}
            onClick={() => void persistArticle('Draft', 'save')}
          >
            {busyAction === 'save' ? <Loader2 className="animate-spin" /> : <Save />}
            <span>Save Draft</span>
          </Button>

          {isAdmin && (status === 'Published' && savedArticleId !== null ? (
            <Button
              variant="outline"
              size="sm"
              disabled={isReadOnly}
              onClick={() => void handleUnpublish()}
            >
              {busyAction === 'unpublish' ? <Loader2 className="animate-spin" /> : <Undo2 />}
              <span>Unpublish</span>
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={isReadOnly}
              onClick={() => void persistArticle('Published', 'publish')}
            >
              {busyAction === 'publish' ? <Loader2 className="animate-spin" /> : <Send />}
              <span>Publish</span>
            </Button>
          ))}

          {isAdmin && savedArticleId !== null && status !== 'Archived' && (
            <Button
              variant="outline"
              size="sm"
              disabled={isReadOnly}
              onClick={() => void handleArchive()}
            >
              {busyAction === 'archive' ? <Loader2 className="animate-spin" /> : <Archive />}
              <span>Archive</span>
            </Button>
          )}

          {isAdmin && savedArticleId !== null && (
            <Button
              variant="destructive"
              size="sm"
              disabled={isReadOnly}
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Trash2 />
              <span>Delete</span>
            </Button>
          )}
        </div>
      </div>

      {/* RBAC Permission Notice for Non-Admin Users */}
      {!canManageArticles && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle className="flex items-center gap-2">
                <span>Insufficient permissions</span>
                <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px]">
                  ROLE: {user?.role ?? 'Member'}
                </Badge>
              </AlertTitle>
              <AlertDescription className="mt-0.5">
                Members may edit their own drafts. Only administrators may edit published or archived articles.
              </AlertDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild className="shrink-0">
            <Link to="/articles">Back to list</Link>
          </Button>
        </Alert>
      )}

      {/* Action Feedback & Error Banners */}
      {actionError && (
        <Alert variant="destructive">
          <AlertCircle />
          <div className="min-w-0 flex-1">
            <AlertTitle>Action failed</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            <X />
          </Button>
        </Alert>
      )}

      {statusMessage && (
        <Alert className="items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
              {statusMessage}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss status message"
          >
            <X />
          </Button>
        </Alert>
      )}

      {/* Two-Column Workspace Layout */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Main Editor Pane */}
        <div className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="article-title">Title</Label>
              <span className="font-mono text-[11px] text-zinc-400">
                {title.length}/{MAX_TITLE_LENGTH}
              </span>
            </div>
            <Input
              id="article-title"
              value={title}
              maxLength={MAX_TITLE_LENGTH}
              disabled={isReadOnly}
              placeholder="e.g., SignalR Real-Time Notification & Chat Hub Architecture"
              onChange={(e) => {
                setTitle(e.target.value)
                if (fieldErrors.title) {
                  setFieldErrors((prev) => ({ ...prev, title: undefined }))
                }
              }}
              aria-invalid={Boolean(fieldErrors.title)}
              aria-describedby={fieldErrors.title ? 'article-title-error' : undefined}
              className="h-9 text-sm font-medium"
            />
            {fieldErrors.title && (
              <p id="article-title-error" className="font-mono text-xs text-destructive">
                {fieldErrors.title}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="article-excerpt">Summary / Excerpt</Label>
              <span className="font-mono text-[11px] text-zinc-400">
                {excerpt.length}/{MAX_EXCERPT_LENGTH}
              </span>
            </div>
            <Input
              id="article-excerpt"
              value={excerpt}
              maxLength={MAX_EXCERPT_LENGTH}
              disabled={isReadOnly}
              placeholder="Concise 1-line summary displayed in Knowledge Base search results..."
              onChange={(e) => setExcerpt(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="article-content">Content</Label>
            <MarkdownEditor
              id="article-content"
              value={content}
              disabled={isReadOnly}
              error={fieldErrors.content}
              onChange={(next) => {
                setContent(next)
                if (fieldErrors.content) {
                  setFieldErrors((prev) => ({ ...prev, content: undefined }))
                }
              }}
            />
            {fieldErrors.content && (
              <p id="article-content-error" className="font-mono text-xs text-destructive">
                {fieldErrors.content}
              </p>
            )}
          </div>
        </div>

        {/* Metadata & Attachments Sidebar */}
        <aside
          aria-label="Article metadata and attachments"
          className="flex w-full flex-col gap-5 border-t border-zinc-200 pt-5 lg:w-80 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 dark:border-zinc-800"
        >
          {/* Category Selector */}
          <div className="space-y-1.5">
            <Label htmlFor="article-category">Category</Label>
            <NativeSelect
              id="article-category"
              value={category}
              disabled={isReadOnly}
              onChange={(e) => {
                setCategory(e.target.value)
                if (fieldErrors.category) {
                  setFieldErrors((prev) => ({ ...prev, category: undefined }))
                }
              }}
              aria-invalid={Boolean(fieldErrors.category)}
              aria-describedby={fieldErrors.category ? 'article-category-error' : undefined}
              className="w-full"
            >
              <option value="">Select a category...</option>
              {categoryOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </NativeSelect>
            {fieldErrors.category && (
              <p id="article-category-error" className="font-mono text-xs text-destructive">
                {fieldErrors.category}
              </p>
            )}
          </div>

          <Separator />

          {/* Tag Selector / Creator */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="article-tag-input">Tags</Label>
              <span className="font-mono text-[10px] text-zinc-400">Press Enter to add</span>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Hash
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
                />
                <Input
                  id="article-tag-input"
                  value={tagInput}
                  disabled={isReadOnly}
                  placeholder="Add or filter tags..."
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleTagKeyDown}
                  className="pl-7 font-mono text-xs"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={isReadOnly || !normalizeTag(tagInput)}
                onClick={() => addTag(tagInput)}
                aria-label="Add tag"
              >
                <Plus className="size-3.5" />
              </Button>
            </div>

            {tags.length > 0 && (
              <div aria-label="Selected tags" className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex h-5 items-center gap-1 rounded-sm border border-zinc-300 bg-zinc-100 px-1.5 font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => removeTag(tag)}
                      aria-label={`Remove tag ${tag}`}
                      className="cursor-pointer text-zinc-500 hover:text-zinc-900 disabled:cursor-not-allowed dark:hover:text-zinc-100"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {filteredTagSuggestions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Existing tags
                </p>
                <div className="flex flex-wrap gap-1">
                  {filteredTagSuggestions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => addTag(tag)}
                      className="inline-flex h-5 cursor-pointer items-center rounded-sm border border-zinc-200 bg-white px-1.5 font-mono text-[11px] text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-100"
                    >
                      +{tag}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Separator />

          {/* Attachment Upload & Manager (FE-008) */}
          <AttachmentManager
            attachments={attachments}
            uploadingFiles={uploadingFiles}
            queuedFiles={queuedFiles}
            isSavedArticle={savedArticleId !== null}
            disabled={isReadOnly}
            onFilesAccepted={handleFilesAccepted}
            onRemoveQueuedFile={handleRemoveQueuedFile}
            onDeleteAttachment={handleDeleteAttachment}
          />
        </aside>
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="w-[min(26rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Delete article</DialogTitle>
            <DialogDescription>
              ARTICLE #{savedArticleId} · PERMANENT ACTION
            </DialogDescription>
          </DialogHeader>
          <div className="px-4 py-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            Are you sure you want to permanently delete{' '}
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              {title.trim() || `Article #${savedArticleId}`}
            </span>
            ? This action cannot be undone.
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={busyAction === 'delete'}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busyAction === 'delete'}
              onClick={() => void handleConfirmDelete()}
            >
              {busyAction === 'delete' ? <Loader2 className="animate-spin" /> : <Trash2 />}
              <span>Delete Article</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
