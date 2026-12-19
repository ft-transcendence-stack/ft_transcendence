import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Hash,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import {
  ARTICLE_SUBCATEGORIES,
  fetchArticles,
  fetchCategoriesAndTags,
  getCategoryLabel,
  type ArticleSearchParams,
  type ArticleCategoryRef,
  type ArticleSortBy,
  type ArticleSortOrder,
  type ArticleSummaryDto,
  type PaginatedResponse,
} from '@/api/articlesApi'
import { ApiError } from '@/api/authApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'
import { FOCUS_ARTICLE_SEARCH_EVENT } from '@/lib/events'
import { cn } from '@/lib/utils'

type SortPreset =
  | 'updatedAt:desc'
  | 'updatedAt:asc'
  | 'title:asc'
  | 'commentCount:desc'

const SORT_OPTIONS: readonly { value: SortPreset; label: string }[] = [
  { value: 'updatedAt:desc', label: 'Updated: Newest' },
  { value: 'updatedAt:asc', label: 'Updated: Oldest' },
  { value: 'title:asc', label: 'Title: A–Z' },
  { value: 'commentCount:desc', label: 'Most Discussed' },
] as const

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

function parseSortPreset(sortByParam: string | null, sortOrderParam: string | null): SortPreset {
  const combined = `${sortByParam ?? ''}:${sortOrderParam ?? ''}`
  if (
    combined === 'updatedAt:desc' ||
    combined === 'updatedAt:asc' ||
    combined === 'title:asc' ||
    combined === 'commentCount:desc'
  ) {
    return combined
  }
  return 'updatedAt:desc'
}

function splitSortPreset(preset: SortPreset): {
  sortBy: ArticleSortBy
  sortOrder: ArticleSortOrder
} {
  const [sortBy, sortOrder] = preset.split(':') as [ArticleSortBy, ArticleSortOrder]
  return { sortBy, sortOrder }
}

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function parsePageSize(raw: string | null): number {
  const parsed = parsePositiveInt(raw, 10)
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed) ? parsed : 10
}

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
    year: 'numeric',
  })
}

function ArticleListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul
      aria-label="Loading articles"
      className="divide-y divide-zinc-200 dark:divide-zinc-800"
    >
      {Array.from({ length: rows }).map((_, index) => (
        <li
          key={index}
          className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-3/5 max-w-md" />
            <Skeleton className="h-3.5 w-4/5 max-w-xl" />
            <div className="flex items-center gap-1.5 pt-0.5">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-5 w-14" />
              <Skeleton className="h-5 w-16" />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <div className="flex items-center gap-2">
              <Skeleton className="size-6 rounded-sm" />
              <Skeleton className="h-3.5 w-20" />
            </div>
            <Skeleton className="h-3.5 w-12" />
            <Skeleton className="h-3.5 w-8" />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function KnowledgeBasePage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'Admin'
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const searchInputRef = useRef<HTMLInputElement>(null)

  const urlQ = searchParams.get('q') ?? ''
  const urlCategory = searchParams.get('category') ?? ''
  const urlTag = searchParams.get('tag') ?? ''
  const sortPreset = parseSortPreset(
    searchParams.get('sortBy'),
    searchParams.get('sortOrder'),
  )
  const { sortBy, sortOrder } = splitSortPreset(sortPreset)
  const page = parsePositiveInt(searchParams.get('page'), 1)
  const pageSize = parsePageSize(searchParams.get('pageSize'))

  const [searchInput, setSearchInput] = useState(urlQ)
  const [syncedUrlQ, setSyncedUrlQ] = useState(urlQ)
  if (syncedUrlQ !== urlQ) {
    setSyncedUrlQ(urlQ)
    setSearchInput(urlQ)
  }

  const [retryNonce, setRetryNonce] = useState(0)

  const updateParams = useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(updates)) {
            if (value === null || value === '') {
              next.delete(key)
            } else {
              next.set(key, value)
            }
          }
          if (resetPage) {
            next.delete('page')
          }
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  // Debounce keyword input -> URL search params
  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === urlQ.trim()) {
      return
    }
    const timer = window.setTimeout(() => {
      updateParams({ q: trimmed || null }, true)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchInput, urlQ, updateParams])

  // Focus search input when triggered via topbar button or Cmd/Ctrl+K
  const focusSearchTimestamp =
    (location.state as { focusSearch?: number } | null)?.focusSearch ?? 0

  useEffect(() => {
    if (focusSearchTimestamp > 0) {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
  }, [focusSearchTimestamp])

  useEffect(() => {
    const handleFocusEvent = () => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
    window.addEventListener(FOCUS_ARTICLE_SEARCH_EVENT, handleFocusEvent)
    return () => window.removeEventListener(FOCUS_ARTICLE_SEARCH_EVENT, handleFocusEvent)
  }, [])

  const requestParams = useMemo<ArticleSearchParams>(
    () => ({
      q: urlQ || undefined,
      categoryId: urlCategory || undefined,
      tag: urlTag || undefined,
      sortBy,
      sortOrder,
      page,
      pageSize,
    }),
    [urlQ, urlCategory, urlTag, sortBy, sortOrder, page, pageSize],
  )

  const queryKey = useMemo(
    () => JSON.stringify({ ...requestParams, retryNonce }),
    [requestParams, retryNonce],
  )

  const [fetchState, setFetchState] = useState<{
    key: string
    data: PaginatedResponse<ArticleSummaryDto> | null
    error: string | null
  }>({
    key: '',
    data: null,
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    fetchArticles(requestParams, controller.signal)
      .then((result) => {
        setFetchState({ key: queryKey, data: result, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        const message =
          err instanceof ApiError
            ? err.message
            : 'Unable to load articles. Please try again.'
        setFetchState({ key: queryKey, data: null, error: message })
      })

    return () => controller.abort()
  }, [queryKey, requestParams])

  const [availableCategories, setAvailableCategories] = useState<ArticleCategoryRef[]>([])
  useEffect(() => {
    const controller = new AbortController()
    void fetchCategoriesAndTags(controller.signal)
      .then((result) => setAvailableCategories(result.categories))
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  const isLoading = fetchState.key !== queryKey
  const errorMessage = fetchState.key === queryKey ? fetchState.error : null
  const result = fetchState.key === queryKey ? fetchState.data : null
  const articles = result?.items ?? []
  const totalCount = result?.totalCount ?? 0
  const currentPage = result?.page ?? page
  const totalPages = result?.totalPages ?? 1

  const showingStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1
  const showingEnd = Math.min(currentPage * pageSize, totalCount)

  const hasActiveFilters = Boolean(urlQ || urlCategory || urlTag)

  const activeSubcategoryOption = useMemo(() => {
    if (!urlCategory) return null
    const isTopLevel = availableCategories.some((cat) => cat.id === urlCategory)
    if (isTopLevel) return null
    const knownSub = ARTICLE_SUBCATEGORIES.find((cat) => cat.id === urlCategory)
    return knownSub ?? { id: urlCategory, label: getCategoryLabel(urlCategory) }
  }, [urlCategory, availableCategories])
  const categoryLabel = availableCategories.find((category) => category.id === urlCategory)?.label ?? getCategoryLabel(urlCategory)

  const handleResetFilters = () => {
    setSearchInput('')
    setSyncedUrlQ('')
    setSearchParams({}, { replace: true })
  }

  const handleClearSearch = () => {
    setSearchInput('')
    updateParams({ q: null }, true)
    searchInputRef.current?.focus()
  }

  const handleCategoryChange = (value: string) => {
    updateParams({ category: value || null }, true)
  }

  const handleTagToggle = (tag: string) => {
    const nextTag = urlTag.toLowerCase() === tag.toLowerCase() ? null : tag
    updateParams({ tag: nextTag }, true)
  }

  const handleSortChange = (preset: SortPreset) => {
    const next = splitSortPreset(preset)
    updateParams({ sortBy: next.sortBy, sortOrder: next.sortOrder }, true)
  }

  const handlePageSizeChange = (nextSize: number) => {
    updateParams({ pageSize: nextSize === 10 ? null : String(nextSize) }, true)
  }

  const handlePageChange = (nextPage: number) => {
    updateParams({ page: nextPage <= 1 ? null : String(nextPage) }, false)
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* Header & Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Knowledge Base
          </h1>
          <Badge
            variant="secondary"
            className="h-5 rounded-sm px-1.5 font-mono text-xs font-normal text-zinc-600 dark:text-zinc-300"
          >
            {isLoading && !result
              ? '...'
              : `${totalCount} ${totalCount === 1 ? 'article' : 'articles'}`}
          </Badge>
        </div>

        {isAdmin && (
          <Button size="sm" asChild>
            <Link to="/articles/new">
              <Plus />
              <span>New Article</span>
            </Link>
          </Button>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
            />
            <Input
              ref={searchInputRef}
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by title, content, or tag..."
              aria-label="Search articles by title, content, or tag"
              className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <NativeSelect
              aria-label="Filter by category"
              value={urlCategory}
              onChange={(event) => handleCategoryChange(event.target.value)}
              className="w-full sm:w-44"
            >
              <option value="">All Categories</option>
              {availableCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
              {activeSubcategoryOption && (
                <option value={activeSubcategoryOption.id}>
                  {activeSubcategoryOption.label}
                </option>
              )}
            </NativeSelect>

            <NativeSelect
              aria-label="Sort articles"
              value={sortPreset}
              onChange={(event) => handleSortChange(event.target.value as SortPreset)}
              className="w-full sm:w-44"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        {/* Active Filter Pills */}
        {hasActiveFilters && (
          <div
            aria-label="Active filters"
            className="flex flex-wrap items-center gap-1.5 text-xs"
          >
            <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              Filters:
            </span>

            {urlCategory && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                <span className="font-mono text-[10px] text-zinc-500">cat:</span>
                <span>{categoryLabel}</span>
                <button
                  type="button"
                  onClick={() => handleCategoryChange('')}
                  aria-label={`Remove category filter ${categoryLabel}`}
                  className="ml-0.5 cursor-pointer rounded-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}

            {urlTag && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-zinc-300 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-white dark:border-zinc-600 dark:bg-zinc-100 dark:text-zinc-950">
                <Hash className="size-3" />
                <span>{urlTag}</span>
                <button
                  type="button"
                  onClick={() => updateParams({ tag: null }, true)}
                  aria-label={`Remove tag filter ${urlTag}`}
                  className="ml-0.5 cursor-pointer rounded-xs opacity-75 hover:opacity-100"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}

            {urlQ && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                <span className="text-zinc-500">q:</span>
                <span className="max-w-44 truncate">&ldquo;{urlQ}&rdquo;</span>
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Remove keyword filter"
                  className="ml-0.5 cursor-pointer rounded-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <X className="size-3" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-1 cursor-pointer font-mono text-[11px] text-zinc-500 underline-offset-4 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
            >
              Reset all
            </button>
          </div>
        )}
      </div>

      {/* Inline Error Alert */}
      {errorMessage && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Failed to load articles</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRetryNonce((current) => current + 1)}
            className="shrink-0"
          >
            <RotateCcw />
            Retry
          </Button>
        </Alert>
      )}

      {/* High-Density Article List Container */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="hidden items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500 sm:flex dark:border-zinc-800 dark:bg-zinc-900/60">
          <span>Article</span>
          <div className="flex items-center gap-6">
            <span className="w-32 text-left">Author</span>
            <span className="w-16 text-right">Updated</span>
            <span className="w-10 text-right">Disc.</span>
          </div>
        </div>

        {isLoading ? (
          <ArticleListSkeleton rows={Math.min(pageSize, 6)} />
        ) : articles.length > 0 ? (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {articles.map((article) => (
              <li
                key={article.id}
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-zinc-50/80 sm:flex-row sm:items-center sm:justify-between sm:gap-6 dark:hover:bg-zinc-900/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/articles/${article.id}`}
                      className="text-sm font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-zinc-100"
                    >
                      {article.title}
                    </Link>
                    {article.status !== 'Published' && (
                      <Badge
                        variant="outline"
                        className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal uppercase text-zinc-500"
                      >
                        {article.status}
                      </Badge>
                    )}
                  </div>

                  <p className="mt-1 line-clamp-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                    {article.excerpt}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCategoryChange(article.category.id)}
                      className={cn(
                        'inline-flex h-5 cursor-pointer items-center rounded-sm border px-1.5 text-[11px] font-medium transition-colors',
                        urlCategory === article.category.id
                          ? 'border-zinc-400 bg-zinc-100 text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100',
                      )}
                    >
                      {article.category.label}
                    </button>

                    {article.tags.map((tag) => {
                      const isTagActive = urlTag.toLowerCase() === tag.toLowerCase()
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleTagToggle(tag)}
                          aria-pressed={isTagActive}
                          className={cn(
                            'inline-flex h-5 cursor-pointer items-center rounded-sm border px-1.5 font-mono text-[11px] transition-colors',
                            isTagActive
                              ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                              : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100',
                          )}
                        >
                          #{tag}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-4 border-t border-zinc-100 pt-2 text-xs text-zinc-500 sm:justify-end sm:gap-6 sm:border-0 sm:pt-0 dark:border-zinc-800/70">
                  <div className="flex items-center gap-2 sm:w-32">
                    <Avatar size="sm" className="rounded-sm">
                      {article.author.avatarUrl ? (
                        <AvatarImage
                          src={article.author.avatarUrl}
                          alt={article.author.username}
                        />
                      ) : null}
                      <AvatarFallback className="rounded-sm bg-zinc-200 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                        {getInitials(article.author.username)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="truncate text-xs text-zinc-700 dark:text-zinc-300">
                      {article.author.username}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 sm:gap-6">
                    <time
                      dateTime={article.updatedAt}
                      title={new Date(article.updatedAt).toLocaleString()}
                      className="font-mono text-xs text-zinc-500 sm:w-16 sm:text-right"
                    >
                      {formatRelativeTime(article.updatedAt)}
                    </time>

                    <span
                      className="inline-flex items-center justify-end gap-1 font-mono text-xs text-zinc-500 sm:w-10"
                      title={`${article.commentCount} comments`}
                    >
                      <MessageSquare className="size-3.5 text-zinc-400" />
                      <span>{article.commentCount}</span>
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : !errorMessage ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <span className="flex size-10 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
              <FileSearch className="size-5" />
            </span>
            <h2 className="mt-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No matching articles
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500 dark:text-zinc-400">
              {hasActiveFilters
                ? 'No articles matched your current search query or selected filters. Try broadening your criteria.'
                : 'There are no published articles in the knowledge base yet.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={handleResetFilters}>
                  <RotateCcw />
                  Reset filters
                </Button>
              ) : isAdmin ? (
                <Button size="sm" asChild>
                  <Link to="/articles/new">
                    <Plus />
                    New Article
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Pagination Footer */}
        <div className="flex flex-col gap-3 border-t border-zinc-200 bg-zinc-50/60 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900/40">
          <p className="font-mono text-xs text-zinc-500">
            {totalCount === 0
              ? 'Showing 0 of 0 articles'
              : `Showing ${showingStart}–${showingEnd} of ${totalCount} ${totalCount === 1 ? 'article' : 'articles'}`}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-mono text-xs text-zinc-500">
              <span>Per page</span>
              <NativeSelect
                aria-label="Articles per page"
                value={String(pageSize)}
                onChange={(event) => handlePageSizeChange(Number(event.target.value))}
                className="h-7 w-18 font-mono text-xs"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </NativeSelect>
            </label>

            <span className="font-mono text-xs text-zinc-500">
              Page {currentPage} / {totalPages}
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={isLoading || currentPage <= 1}
              >
                <ChevronLeft />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={isLoading || currentPage >= totalPages}
              >
                Next
                <ChevronRight />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
