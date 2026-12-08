import { ApiError, getStoredToken } from '@/api/authApi'

export type ArticleStatus = 'Draft' | 'Published' | 'Archived'

export type ArticleSortBy = 'updatedAt' | 'title' | 'commentCount'

export type ArticleSortOrder = 'asc' | 'desc'

export interface ArticleCategoryRef {
  id: string
  label: string
  parentId?: string
}

export interface ArticleAuthorRef {
  id: number
  username: string
  avatarUrl?: string | null
}

export interface ArticleSummaryDto {
  id: number
  title: string
  slug: string
  excerpt: string
  category: ArticleCategoryRef
  tags: string[]
  author: ArticleAuthorRef
  status: ArticleStatus
  updatedAt: string
  commentCount: number
}

export interface ArticleSearchParams {
  q?: string
  categoryId?: string
  tag?: string
  sortBy?: ArticleSortBy
  sortOrder?: ArticleSortOrder
  page?: number
  pageSize?: number
}

export interface PaginatedResponse<T> {
  items: T[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

export const ARTICLE_CATEGORIES: readonly ArticleCategoryRef[] = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'setup', label: 'Setup & DevOps' },
  { id: 'backend', label: 'Backend API' },
  { id: 'frontend', label: 'Frontend' },
] as const

export const ARTICLE_SUBCATEGORIES: readonly ArticleCategoryRef[] = [
  { id: 'system-overview', label: 'System Overview', parentId: 'architecture' },
  { id: 'docker-compose', label: 'Docker Compose', parentId: 'setup' },
] as const

const ALL_CATEGORIES_MAP = new Map<string, ArticleCategoryRef>(
  [...ARTICLE_CATEGORIES, ...ARTICLE_SUBCATEGORIES].map((cat) => [cat.id, cat]),
)

export function getCategoryLabel(categoryId: string): string {
  return ALL_CATEGORIES_MAP.get(categoryId)?.label ?? categoryId
}

interface BackendArticleResponseDto {
  id: number
  title: string
  content: string
  category: string
  authorId: number
  authorUsername?: string | null
  createdAtUtc: string
  updatedAtUtc?: string | null
  commentCount: number
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function resolveCategoryRef(rawCategory: string): ArticleCategoryRef {
  const normalized = rawCategory.trim().toLowerCase()
  for (const cat of ALL_CATEGORIES_MAP.values()) {
    if (cat.id === normalized || cat.label.toLowerCase() === normalized) {
      return cat
    }
  }
  return {
    id: slugify(rawCategory) || 'general',
    label: rawCategory.trim() || 'General',
  }
}

function buildExcerpt(content: string): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`[\]()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= 150) return plain
  return `${plain.slice(0, 147).trimEnd()}...`
}

function mapBackendArticle(dto: BackendArticleResponseDto): ArticleSummaryDto {
  return {
    id: dto.id,
    title: dto.title,
    slug: slugify(dto.title),
    excerpt: buildExcerpt(dto.content),
    category: resolveCategoryRef(dto.category),
    tags: [],
    author: {
      id: dto.authorId,
      username: dto.authorUsername ?? `user-${dto.authorId}`,
      avatarUrl: null,
    },
    status: 'Published',
    updatedAt: dto.updatedAtUtc ?? dto.createdAtUtc,
    commentCount: dto.commentCount,
  }
}

function isPaginatedResponse(
  payload: unknown,
): payload is PaginatedResponse<ArticleSummaryDto> {
  if (typeof payload !== 'object' || payload === null) return false
  const record = payload as Record<string, unknown>
  return (
    Array.isArray(record.items) &&
    typeof record.totalCount === 'number' &&
    typeof record.page === 'number' &&
    typeof record.pageSize === 'number' &&
    typeof record.totalPages === 'number'
  )
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

const MOCK_ARTICLES: ArticleSummaryDto[] = [
  {
    id: 101,
    title: 'Docker Compose Local Stack & Environment Bootstrapping',
    slug: 'docker-compose-local-stack',
    excerpt:
      'Configure PostgreSQL, ASP.NET Core Web API, Vite frontend, and Nginx reverse proxy with a single compose profile.',
    category: { id: 'docker-compose', label: 'Docker Compose', parentId: 'setup' },
    tags: ['docker', 'nginx', 'devops', 'onboarding'],
    author: { id: 2, username: 'Sara Chen', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(0.4),
    commentCount: 14,
  },
  {
    id: 102,
    title: 'SignalR Real-Time Notification & Chat Hub Architecture',
    slug: 'signalr-notification-chat-architecture',
    excerpt:
      'WebSocket lifecycle, JWT access_token query authentication, group subscriptions, and automatic reconnect backoff.',
    category: { id: 'system-overview', label: 'System Overview', parentId: 'architecture' },
    tags: ['signalr', 'websockets', 'realtime', 'auth'],
    author: { id: 3, username: 'Omar Haddad', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(2.5),
    commentCount: 19,
  },
  {
    id: 103,
    title: 'JWT Authentication Flow & Role-Based Authorization Matrix',
    slug: 'jwt-auth-rbac-matrix',
    excerpt:
      'Token signing configuration, Bearer header enforcement, and Member / Moderator / Admin permission boundaries.',
    category: { id: 'backend', label: 'Backend API' },
    tags: ['jwt', 'security', 'aspnet', 'auth'],
    author: { id: 1, username: 'Yaman Alrifai', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(5),
    commentCount: 9,
  },
  {
    id: 104,
    title: 'EF Core PostgreSQL Schema Migrations & Repository Patterns',
    slug: 'ef-core-postgresql-migrations',
    excerpt:
      'Applying deterministic migrations, Unit of Work transactions, and composite indexes for article search queries.',
    category: { id: 'backend', label: 'Backend API' },
    tags: ['ef-core', 'postgresql', 'migrations', 'dotnet'],
    author: { id: 4, username: 'Tariq Mansour', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(11),
    commentCount: 7,
  },
  {
    id: 105,
    title: 'React 19 + Vite Design System & Zinc Token Guidelines',
    slug: 'react-vite-design-system-guidelines',
    excerpt:
      'Strict hairline borders, accessible Radix UI primitives, Tailwind v4 CSS variables, and high-density layout rules.',
    category: { id: 'frontend', label: 'Frontend' },
    tags: ['react', 'tailwind', 'radix-ui', 'design-system'],
    author: { id: 1, username: 'Yaman Alrifai', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(18),
    commentCount: 11,
  },
  {
    id: 106,
    title: 'OnBoardme System Topology & Request Routing Overview',
    slug: 'onboardme-system-topology',
    excerpt:
      'End-to-end traffic flow from browser through Nginx proxy to REST controllers, SignalR hubs, and PostgreSQL storage.',
    category: { id: 'system-overview', label: 'System Overview', parentId: 'architecture' },
    tags: ['architecture', 'nginx', 'overview'],
    author: { id: 2, username: 'Sara Chen', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(27),
    commentCount: 6,
  },
  {
    id: 107,
    title: 'PostgreSQL Automated Backup & Point-in-Time Recovery Runbook',
    slug: 'postgresql-backup-pitr-runbook',
    excerpt:
      'Scheduled pg_dump verification, volume snapshots, and step-by-step recovery drills for self-hosted deployments.',
    category: { id: 'setup', label: 'Setup & DevOps' },
    tags: ['postgresql', 'backup', 'runbook', 'devops'],
    author: { id: 2, username: 'Sara Chen', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(39),
    commentCount: 12,
  },
  {
    id: 108,
    title: 'File Attachment Storage, MIME Validation & Size Limits',
    slug: 'file-attachment-storage-validation',
    excerpt:
      'Safe multipart upload handling, content-type inspection, download headers, and preview rendering rules.',
    category: { id: 'backend', label: 'Backend API' },
    tags: ['uploads', 'security', 'aspnet'],
    author: { id: 4, username: 'Tariq Mansour', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(54),
    commentCount: 4,
  },
  {
    id: 109,
    title: 'URL-Synced Search, Filtering & Pagination in React Router v7',
    slug: 'url-synced-search-react-router',
    excerpt:
      'Managing debounced queries, category filters, tag chips, and pagination offsets cleanly with useSearchParams.',
    category: { id: 'frontend', label: 'Frontend' },
    tags: ['react', 'router', 'search', 'typescript'],
    author: { id: 5, username: 'Lina Darwish', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(72),
    commentCount: 8,
  },
  {
    id: 110,
    title: 'Public API Keys: Scoped Hashing, Rate Limiting & Revocation',
    slug: 'public-api-keys-rate-limiting',
    excerpt:
      'Issuing one-time display tokens, SHA-256 key verification middleware, and per-key request quota enforcement.',
    category: { id: 'architecture', label: 'Architecture' },
    tags: ['api-keys', 'security', 'rate-limit'],
    author: { id: 3, username: 'Omar Haddad', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(96),
    commentCount: 5,
  },
  {
    id: 111,
    title: 'JSON & CSV Knowledge Base Export/Import Schema Specification',
    slug: 'json-csv-export-import-spec',
    excerpt:
      'Canonical field mapping, validation error reporting, and idempotent upsert rules for bulk workspace transfers.',
    category: { id: 'backend', label: 'Backend API' },
    tags: ['import-export', 'csv', 'json', 'schema'],
    author: { id: 4, username: 'Tariq Mansour', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(128),
    commentCount: 3,
  },
  {
    id: 112,
    title: 'Frontend Accessibility & Keyboard Navigation Checklist',
    slug: 'frontend-accessibility-checklist',
    excerpt:
      'Focus ring contrast, landmark hierarchy, Cmd/Ctrl+K shortcuts, ARIA live regions, and screen-reader labels.',
    category: { id: 'frontend', label: 'Frontend' },
    tags: ['a11y', 'frontend', 'keyboard'],
    author: { id: 5, username: 'Lina Darwish', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(168),
    commentCount: 2,
  },
  {
    id: 113,
    title: 'CI/CD Pipeline Checks: ESLint, TypeScript Build & dotnet test',
    slug: 'ci-cd-pipeline-checks',
    excerpt:
      'Required status gates, container image tagging, and zero-warning verification before merging feature slices.',
    category: { id: 'setup', label: 'Setup & DevOps' },
    tags: ['ci-cd', 'devops', 'typescript', 'dotnet'],
    author: { id: 2, username: 'Sara Chen', avatarUrl: null },
    status: 'Draft',
    updatedAt: hoursAgo(210),
    commentCount: 1,
  },
  {
    id: 114,
    title: 'Error Handling Middleware & Structured Logging Conventions',
    slug: 'error-handling-structured-logging',
    excerpt:
      'Consistent JSON error envelopes, correlation trace IDs, and ASP.NET Core log levels across environments.',
    category: { id: 'architecture', label: 'Architecture' },
    tags: ['logging', 'aspnet', 'architecture'],
    author: { id: 3, username: 'Omar Haddad', avatarUrl: null },
    status: 'Published',
    updatedAt: hoursAgo(264),
    commentCount: 6,
  },
]

function filterSortPaginate(
  articles: ArticleSummaryDto[],
  params: ArticleSearchParams,
): PaginatedResponse<ArticleSummaryDto> {
  const q = params.q?.trim().toLowerCase() ?? ''
  const categoryId = params.categoryId?.trim().toLowerCase() ?? ''
  const tag = params.tag?.trim().toLowerCase() ?? ''
  const sortBy: ArticleSortBy = params.sortBy ?? 'updatedAt'
  const sortOrder: ArticleSortOrder = params.sortOrder ?? 'desc'
  const pageSize = Math.max(1, params.pageSize ?? 10)

  const filtered = articles.filter((article) => {
    if (categoryId) {
      const catId = article.category.id.toLowerCase()
      const parentId = article.category.parentId?.toLowerCase() ?? ''
      const catLabel = article.category.label.toLowerCase()
      if (catId !== categoryId && parentId !== categoryId && catLabel !== categoryId) {
        return false
      }
    }

    if (tag) {
      const hasTag = article.tags.some((item) => item.toLowerCase() === tag)
      if (!hasTag) return false
    }

    if (q) {
      const haystack = [
        article.title,
        article.excerpt,
        article.category.label,
        article.author.username,
        ...article.tags,
      ]
        .join(' ')
        .toLowerCase()
      if (!haystack.includes(q)) return false
    }

    return true
  })

  const sorted = [...filtered].sort((a, b) => {
    let comparison: number
    if (sortBy === 'title') {
      comparison = a.title.localeCompare(b.title)
    } else if (sortBy === 'commentCount') {
      comparison = a.commentCount - b.commentCount
    } else {
      comparison = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
    }
    return sortOrder === 'asc' ? comparison : -comparison
  })

  const totalCount = sorted.length
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const page = Math.min(Math.max(1, params.page ?? 1), totalPages)
  const start = (page - 1) * pageSize
  const items = sorted.slice(start, start + pageSize)

  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages,
  }
}

function buildQueryString(params: ArticleSearchParams): string {
  const search = new URLSearchParams()
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.categoryId?.trim()) search.set('categoryId', params.categoryId.trim())
  if (params.tag?.trim()) search.set('tag', params.tag.trim())
  if (params.sortBy) search.set('sortBy', params.sortBy)
  if (params.sortOrder) search.set('sortOrder', params.sortOrder)
  if (params.page) search.set('page', String(params.page))
  if (params.pageSize) search.set('pageSize', String(params.pageSize))
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

export async function fetchArticles(
  params: ArticleSearchParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResponse<ArticleSummaryDto>> {
  const token = getStoredToken()
  const queryString = buildQueryString(params)

  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles${queryString}`, {
      method: 'GET',
      headers,
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    if (import.meta.env.DEV) {
      return filterSortPaginate(MOCK_ARTICLES, params)
    }
    throw new ApiError('Unable to reach the articles API. Check your connection and retry.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    // In local dev, Vite proxy returns 500/502/504 without JSON when backend isn't running
    if (import.meta.env.DEV && response.status >= 500 && !contentType.includes('application/json')) {
      return filterSortPaginate(MOCK_ARTICLES, params)
    }

    let message = `Failed to load articles (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string; title?: string }
        message = body.message ?? body.title ?? message
      } catch {
        // Use default message
      }
    }
    throw new ApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) {
      return filterSortPaginate(MOCK_ARTICLES, params)
    }
    throw new ApiError('Unexpected response format from the articles API.', response.status)
  }

  const payload = (await response.json()) as unknown

  if (isPaginatedResponse(payload)) {
    return payload
  }

  if (Array.isArray(payload)) {
    const normalized = (payload as BackendArticleResponseDto[]).map(mapBackendArticle)
    if (normalized.length === 0 && import.meta.env.DEV && import.meta.env.VITE_BYPASS_AUTH === 'true') {
      return filterSortPaginate(MOCK_ARTICLES, params)
    }
    return filterSortPaginate(normalized, params)
  }

  throw new ApiError('Unrecognized articles response payload.', response.status)
}
