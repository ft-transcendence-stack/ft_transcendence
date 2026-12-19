import { ApiError, getStoredToken, parseErrorResponse } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API, apiFileUrl } from '@/api/config'
import { ARTICLES_CHANGED_EVENT, emitWorkspaceEvent } from '@/lib/events'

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

export interface ArticleAttachmentDto {
  id: number
  originalFileName: string
  contentType: string
  fileSizeBytes: number
  createdAtUtc: string
  downloadUrl: string
  previewUrl?: string | null
  previewContent?: string
  previewDataUrl?: string
}

export interface ArticleDetailDto extends ArticleSummaryDto {
  content: string
  createdAt: string
  attachments: ArticleAttachmentDto[]
}

export type ArticleExportFormat = 'json' | 'csv' | 'markdown'

export interface CreateArticleRequestDto {
  title: string
  content: string
  category: string
  authorId: number
  excerpt?: string
  tags?: string[]
  status?: ArticleStatus
}

export interface UpdateArticleRequestDto {
  title: string
  content: string
  category: string
  excerpt?: string
  tags?: string[]
  status?: ArticleStatus
}

export interface SidebarCategoryDto {
  id: string
  label: string
  articleCount: number
  children?: SidebarCategoryDto[]
}

export interface CategoriesAndTagsResponse {
  categories: ArticleCategoryRef[]
  tags: string[]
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
  categoryId?: number | null
  authorId: number
  authorUsername?: string | null
  createdAtUtc: string
  updatedAtUtc?: string | null
  commentCount: number
}

const STATUS_CODES: Record<ArticleStatus, number> = { Draft: 0, Published: 1, Archived: 2 }

function articlePayload(dto: CreateArticleRequestDto | UpdateArticleRequestDto) {
  const categoryId = /^\d+$/.test(dto.category) ? Number(dto.category) : undefined
  return {
    title: dto.title, content: dto.content, tags: dto.tags, categoryId,
    category: categoryId ? undefined : getCategoryLabel(dto.category),
    status: dto.status === undefined ? undefined : STATUS_CODES[dto.status],
  }
}

export interface BackendAttachmentDto {
  id: number
  fileName: string
  contentType: string
  sizeBytes: number
  createdAtUtc: string
  downloadUrl: string
  previewUrl: string | null
}

export function mapAttachment(file: BackendAttachmentDto): ArticleAttachmentDto {
  return {
    id: file.id, originalFileName: file.fileName, contentType: file.contentType,
    fileSizeBytes: file.sizeBytes, createdAtUtc: file.createdAtUtc,
    downloadUrl: file.downloadUrl, previewUrl: file.previewUrl,
  }
}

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
  if (params.q?.trim()) search.set('query', params.q.trim())
  if (params.categoryId?.trim()) {
    const category = params.categoryId.trim()
    if (/^\d+$/.test(category)) search.set('categoryId', category)
    else search.set('category', getCategoryLabel(category))
  }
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
    response = await fetch(`${API_BASE_URL}/api/articles/search${queryString}`, {
      method: 'GET',
      headers,
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    if (USE_MOCK_API) {
      return filterSortPaginate(getMockArticlesSnapshot(), params)
    }
    throw new ApiError('Unable to reach the articles API. Check your connection and retry.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    // In local dev, Vite proxy returns 500/502/504 without JSON when backend isn't running
    if (USE_MOCK_API && response.status >= 500 && !contentType.includes('application/json')) {
      return filterSortPaginate(getMockArticlesSnapshot(), params)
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
    if (USE_MOCK_API) {
      return filterSortPaginate(getMockArticlesSnapshot(), params)
    }
    throw new ApiError('Unexpected response format from the articles API.', response.status)
  }

  const payload = (await response.json()) as PaginatedResponse<ExtendedBackendArticleDetailDto>
  if (Array.isArray(payload.items)) {
    return { ...payload, items: payload.items.map(mapBackendArticleDetail), totalPages: Math.max(1, payload.totalPages) }
  }

  throw new ApiError('Unrecognized articles response payload.', response.status)
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(2)} MB`
  return `${(mb / 1024).toFixed(2)} GB`
}

const SAMPLE_ARCH_SVG_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="280" viewBox="0 0 720 280">
  <rect width="720" height="280" fill="#fafafa"/>
  <rect x="24" y="96" width="140" height="84" rx="6" fill="#ffffff" stroke="#d4d4d8" stroke-width="1.5"/>
  <text x="94" y="132" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" fill="#18181b">Browser SPA</text>
  <text x="94" y="152" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#71717a">React + Vite</text>
  <line x1="164" y1="138" x2="214" y2="138" stroke="#71717a" stroke-width="1.5"/>
  <rect x="214" y="96" width="130" height="84" rx="6" fill="#ffffff" stroke="#d4d4d8" stroke-width="1.5"/>
  <text x="279" y="132" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" fill="#18181b">Nginx Proxy</text>
  <text x="279" y="152" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#71717a">/api &amp; /hub</text>
  <line x1="344" y1="138" x2="394" y2="138" stroke="#71717a" stroke-width="1.5"/>
  <rect x="394" y="96" width="140" height="84" rx="6" fill="#ffffff" stroke="#d4d4d8" stroke-width="1.5"/>
  <text x="464" y="132" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" fill="#18181b">ASP.NET Core</text>
  <text x="464" y="152" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#71717a">REST + SignalR</text>
  <line x1="534" y1="138" x2="576" y2="138" stroke="#71717a" stroke-width="1.5"/>
  <rect x="576" y="96" width="120" height="84" rx="6" fill="#ffffff" stroke="#d4d4d8" stroke-width="1.5"/>
  <text x="636" y="132" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" fill="#18181b">PostgreSQL</text>
  <text x="636" y="152" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#71717a">EF Core 9</text>
</svg>`,
)}`

const MOCK_ARTICLE_BODIES: Record<number, string> = {
  101: `## Prerequisites

Install Docker Desktop or Docker Engine with the Compose v2 plugin before bootstrapping the OnBoardme stack.

\`\`\`bash
docker --version
docker compose version
\`\`\`

## Start the local services

Copy the template environment file at the repository root and bring up PostgreSQL, ASP.NET Core Web API, Vite frontend, and Nginx:

\`\`\`bash
cp .env.example .env
docker compose up --build
\`\`\`

> The initial build pulls base images and compiles the .NET solution. Subsequent restarts reuse cached Docker layers and complete in seconds.

## Service routing matrix

| Service | Internal Port | Route Prefix | Purpose |
| --- | --- | --- | --- |
| \`frontend\` | \`3000\` | \`/\` | React 19 + Vite SPA |
| \`backend\` | \`8080\` | \`/api/\` | ASP.NET Core REST controllers |
| \`backend\` | \`8080\` | \`/hub/\` | SignalR WebSocket hubs |
| \`db\` | \`5432\` | internal | PostgreSQL 15 persistence |

## Verifying health & Swagger

1. Confirm \`GET /api/health\` returns HTTP \`200 OK\`.
2. Open \`/swagger\` in Development mode to inspect the OpenAPI schema.
3. Verify SignalR upgrades on \`/hub/notifications\` with \`Upgrade: websocket\`.`,

  102: `## Connection lifecycle

OnBoardme broadcasts article notifications and live discussion updates over \`/hub/notifications\` using \`@microsoft/signalr\`.

\`\`\`ts
const connection = new HubConnectionBuilder()
  .withUrl('/hub/notifications', {
    accessTokenFactory: () => getStoredToken() ?? '',
  })
  .withAutomaticReconnect()
  .build()
\`\`\`

## Room membership protocol

When opening an article reader view, clients join the article-scoped SignalR group so broadcasts only reach active viewers:

- **Join:** \`connection.invoke('JoinArticleRoom', String(articleId))\`
- **Leave:** \`connection.invoke('LeaveArticleRoom', String(articleId))\`
- **Re-join:** Re-invoke \`JoinArticleRoom\` inside \`connection.onreconnected()\` after transient drops.

> Always deduplicate incoming \`CommentCreated\` payloads against optimistic or REST responses by \`comment.id\` to avoid duplicate rows for the sender.`,
}

const mockDeletedArticleIds = new Set<number>()
const mockDeletedAttachmentIds = new Set<number>()
const mockCustomArticles = new Map<number, ArticleDetailDto>()
const mockUploadedAttachments = new Map<number, ArticleAttachmentDto[]>()
let nextMockArticleId = 200

export function registerMockAttachment(
  articleId: number,
  attachment: ArticleAttachmentDto,
): void {
  const existing = mockUploadedAttachments.get(articleId) ?? []
  mockUploadedAttachments.set(articleId, [...existing, attachment])
  const customArticle = mockCustomArticles.get(articleId)
  if (customArticle) {
    mockCustomArticles.set(articleId, {
      ...customArticle,
      attachments: [...customArticle.attachments, attachment],
    })
  }
}

export function removeMockAttachment(attachmentId: number, articleId?: number): void {
  mockDeletedAttachmentIds.add(attachmentId)
  if (articleId !== undefined) {
    const uploaded = mockUploadedAttachments.get(articleId)
    if (uploaded) {
      mockUploadedAttachments.set(
        articleId,
        uploaded.filter((item) => item.id !== attachmentId),
      )
    }
    const customArticle = mockCustomArticles.get(articleId)
    if (customArticle) {
      mockCustomArticles.set(articleId, {
        ...customArticle,
        attachments: customArticle.attachments.filter((item) => item.id !== attachmentId),
      })
    }
  } else {
    for (const [aid, list] of mockUploadedAttachments.entries()) {
      mockUploadedAttachments.set(
        aid,
        list.filter((item) => item.id !== attachmentId),
      )
    }
    for (const [aid, article] of mockCustomArticles.entries()) {
      mockCustomArticles.set(aid, {
        ...article,
        attachments: article.attachments.filter((item) => item.id !== attachmentId),
      })
    }
  }
}

function getMockArticlesSnapshot(): ArticleSummaryDto[] {
  const merged = new Map<number, ArticleSummaryDto>()
  for (const item of MOCK_ARTICLES) {
    if (!mockDeletedArticleIds.has(item.id)) {
      merged.set(item.id, item)
    }
  }
  for (const [id, detail] of mockCustomArticles.entries()) {
    if (!mockDeletedArticleIds.has(id)) {
      merged.set(id, {
        id: detail.id,
        title: detail.title,
        slug: detail.slug,
        excerpt: detail.excerpt,
        category: detail.category,
        tags: detail.tags,
        author: detail.author,
        status: detail.status,
        updatedAt: detail.updatedAt,
        commentCount: detail.commentCount,
      })
    }
  }
  return Array.from(merged.values())
}

function buildDefaultMockMarkdown(article: ArticleSummaryDto): string {
  return `## Overview

${article.excerpt}

## Key implementation details

- **Category:** ${article.category.label}
- **Status:** \`${article.status}\`
- **Tags:** ${article.tags.map((tag) => `\`#${tag}\``).join(', ') || '`untagged`'}

\`\`\`bash
# Run local verification checks before opening a PR
npm --prefix frontend run lint
npm --prefix frontend run build
\`\`\`

> Keep this runbook updated whenever DTO fields, environment variables, or deployment steps change.`
}

function buildMockAttachments(articleId: number): ArticleAttachmentDto[] {
  const baseAttachments: ArticleAttachmentDto[] = [
    {
      id: articleId * 10 + 1,
      originalFileName: 'onboardme-topology.svg',
      contentType: 'image/svg+xml',
      fileSizeBytes: 3420,
      createdAtUtc: hoursAgo(6),
      downloadUrl: `/api/articles/${articleId}/attachments/${articleId * 10 + 1}/download`,
      previewDataUrl: SAMPLE_ARCH_SVG_DATA_URL,
    },
    {
      id: articleId * 10 + 2,
      originalFileName: 'docker-compose.override.yml',
      contentType: 'text/yaml',
      fileSizeBytes: 842,
      createdAtUtc: hoursAgo(4),
      downloadUrl: `/api/articles/${articleId}/attachments/${articleId * 10 + 2}/download`,
      previewContent: `services:
  backend:
    environment:
      ASPNETCORE_ENVIRONMENT: Development
      JWT_SECRET_KEY: dev-local-secret-change-me
  frontend:
    environment:
      VITE_API_BASE_URL: ""
    ports:
      - "3000:3000"`,
    },
    {
      id: articleId * 10 + 3,
      originalFileName: 'onboarding-checklist.txt',
      contentType: 'text/plain',
      fileSizeBytes: 512,
      createdAtUtc: hoursAgo(2),
      downloadUrl: `/api/articles/${articleId}/attachments/${articleId * 10 + 3}/download`,
      previewContent: `OnBoardme Local Onboarding Checklist
====================================
1. Copy .env.example to .env
2. Start PostgreSQL + API + Frontend via docker compose up --build
3. Register the first Admin user at /register
4. Verify /api/health and /hub/notifications`,
    },
  ]

  const uploaded = mockUploadedAttachments.get(articleId) ?? []
  return [...baseAttachments, ...uploaded].filter(
    (item) => !mockDeletedAttachmentIds.has(item.id),
  )
}

function buildMockArticleDetail(id: number): ArticleDetailDto | null {
  if (mockDeletedArticleIds.has(id)) return null
  const custom = mockCustomArticles.get(id)
  if (custom) {
    return {
      ...custom,
      attachments: custom.attachments.filter((item) => !mockDeletedAttachmentIds.has(item.id)),
    }
  }
  const summary = MOCK_ARTICLES.find((item) => item.id === id)
  if (!summary) return null

  return {
    ...summary,
    content: MOCK_ARTICLE_BODIES[id] ?? buildDefaultMockMarkdown(summary),
    createdAt: hoursAgo(72),
    attachments: buildMockAttachments(id),
  }
}

interface ExtendedBackendArticleDetailDto extends BackendArticleResponseDto {
  slug?: string
  excerpt?: string
  tags?: string[]
  status?: ArticleStatus | number
  authorAvatarUrl?: string | null
  attachments?: ArticleAttachmentDto[]
}

function normalizeStatus(raw: ArticleStatus | number | undefined): ArticleStatus {
  if (raw === 0 || raw === 'Draft') return 'Draft'
  if (raw === 2 || raw === 'Archived') return 'Archived'
  return 'Published'
}

function mapBackendArticleDetail(dto: ExtendedBackendArticleDetailDto): ArticleDetailDto {
  const summary = mapBackendArticle(dto)
  return {
    ...summary,
    slug: dto.slug ?? summary.slug,
    excerpt: dto.excerpt ?? summary.excerpt,
    category: dto.categoryId
      ? { id: String(dto.categoryId), label: dto.category }
      : { id: dto.category, label: dto.category },
    tags: Array.isArray(dto.tags) ? dto.tags : summary.tags,
    status: normalizeStatus(dto.status),
    author: {
      ...summary.author,
      avatarUrl: dto.authorAvatarUrl ?? null,
    },
    content: dto.content,
    createdAt: dto.createdAtUtc,
    attachments: Array.isArray(dto.attachments) ? dto.attachments : [],
  }
}

function getAuthHeaders(accept = 'application/json'): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: accept }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

export async function fetchArticleById(
  id: number,
  signal?: AbortSignal,
): Promise<ArticleDetailDto> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError('Article not found.', 404)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${id}`, {
      method: 'GET',
      headers: getAuthHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    if (USE_MOCK_API) {
      const mock = buildMockArticleDetail(id)
      if (mock) return mock
      throw new ApiError(`Article #${id} was not found.`, 404)
    }
    throw new ApiError('Unable to reach the articles API. Check your connection and retry.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (
      USE_MOCK_API &&
      ((response.status >= 500 && !contentType.includes('application/json')) ||
        (response.status === 404 && import.meta.env.VITE_BYPASS_AUTH === 'true'))
    ) {
      const mock = buildMockArticleDetail(id)
      if (mock) return mock
      throw new ApiError(`Article #${id} was not found.`, 404)
    }

    let message =
      response.status === 404
        ? `Article #${id} was not found.`
        : `Failed to load article (HTTP ${response.status}).`

    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string; title?: string }
        message = body.message ?? body.title ?? message
      } catch {
        // Keep default message
      }
    }
    throw new ApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      const mock = buildMockArticleDetail(id)
      if (mock) return mock
      throw new ApiError(`Article #${id} was not found.`, 404)
    }
    throw new ApiError('Unexpected response format from the articles API.', response.status)
  }

  const payload = (await response.json()) as ExtendedBackendArticleDetailDto
  const files = await fetch(`${API_BASE_URL}/api/articles/${id}/attachments`, {
    headers: getAuthHeaders(),
    signal,
  })
  if (!files.ok) throw await parseErrorResponse(files, 'Unable to list article attachments.')
  const attachments = ((await files.json()) as BackendAttachmentDto[]).map(mapAttachment)
  return { ...mapBackendArticleDetail(payload), attachments }
}

export async function deleteArticle(id: number): Promise<void> {
  const removeLocalMock = () => {
    mockDeletedArticleIds.add(id)
    mockCustomArticles.delete(id)
    emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
  } catch {
    if (USE_MOCK_API) {
      removeLocalMock()
      return
    }
    throw new ApiError('Unable to reach the articles API.', 0)
  }

  if (!response.ok) {
    if (
      USE_MOCK_API &&
      (response.status === 404 || response.status === 405 || response.status >= 500)
    ) {
      removeLocalMock()
      return
    }
    throw new ApiError(`Failed to delete article (HTTP ${response.status}).`, response.status)
  }

  removeLocalMock()
}

function upsertMockArticle(
  id: number,
  dto: CreateArticleRequestDto | UpdateArticleRequestDto,
  authorFallback?: { id: number; username: string; avatarUrl?: string | null },
): ArticleDetailDto {
  const existing = buildMockArticleDetail(id)
  const now = new Date().toISOString()
  const resolvedCategory = resolveCategoryRef(dto.category)
  const excerpt = dto.excerpt?.trim() || buildExcerpt(dto.content)
  const tags = dto.tags ? [...new Set(dto.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))] : existing?.tags ?? []

  const updated: ArticleDetailDto = {
    id,
    title: dto.title.trim(),
    slug: slugify(dto.title),
    excerpt,
    content: dto.content,
    category: resolvedCategory,
    tags,
    author: existing?.author ?? {
      id: authorFallback?.id ?? ('authorId' in dto ? dto.authorId : 1),
      username: authorFallback?.username ?? 'Yaman Alrifai',
      avatarUrl: authorFallback?.avatarUrl ?? null,
    },
    status: dto.status ?? existing?.status ?? 'Draft',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    commentCount: existing?.commentCount ?? 0,
    attachments: existing?.attachments ?? [],
  }

  mockDeletedArticleIds.delete(id)
  mockCustomArticles.set(id, updated)
  emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  return updated
}

function shouldFallbackMutationInDev(response: Response): boolean {
  if (!USE_MOCK_API) return false
  const contentType = response.headers.get('content-type') ?? ''
  if (response.status === 404 || response.status === 405) return true
  if (response.status >= 500 && !contentType.includes('application/json')) return true
  return false
}

export async function createArticle(
  dto: CreateArticleRequestDto,
  authorFallback?: { id: number; username: string; avatarUrl?: string | null },
): Promise<ArticleDetailDto> {
  const createLocalMock = () => {
    const id = ++nextMockArticleId
    return upsertMockArticle(id, dto, authorFallback)
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles`, {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(articlePayload(dto)),
    })
  } catch {
    if (USE_MOCK_API) {
      return createLocalMock()
    }
    throw new ApiError('Unable to reach the articles API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackMutationInDev(response)) {
      return createLocalMock()
    }
    let message = `Failed to create article (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string; title?: string }
        message = body.message ?? body.title ?? message
      } catch {
        // Keep default
      }
    }
    throw new ApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      return createLocalMock()
    }
    throw new ApiError('Unexpected response format from articles API.', response.status)
  }

  const payload = (await response.json()) as ExtendedBackendArticleDetailDto
  const mapped = mapBackendArticleDetail(payload)
  emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  return {
    ...mapped,
    excerpt: dto.excerpt?.trim() || mapped.excerpt,
    tags: dto.tags && dto.tags.length > 0 ? dto.tags : mapped.tags,
  }
}

export async function updateArticle(
  id: number,
  dto: UpdateArticleRequestDto,
): Promise<ArticleDetailDto> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${id}`, {
      method: 'PUT',
      headers: {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(articlePayload(dto)),
    })
  } catch {
    if (USE_MOCK_API) {
      return upsertMockArticle(id, dto)
    }
    throw new ApiError('Unable to reach the articles API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackMutationInDev(response)) {
      return upsertMockArticle(id, dto)
    }
    let message = `Failed to update article (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string; title?: string }
        message = body.message ?? body.title ?? message
      } catch {
        // Keep default
      }
    }
    throw new ApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      return upsertMockArticle(id, dto)
    }
    throw new ApiError('Unexpected response format from articles API.', response.status)
  }

  const payload = (await response.json()) as ExtendedBackendArticleDetailDto
  const mapped = mapBackendArticleDetail(payload)
  emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  return {
    ...mapped,
    excerpt: dto.excerpt?.trim() || mapped.excerpt,
    tags: dto.tags && dto.tags.length > 0 ? dto.tags : mapped.tags,
  }
}

async function transitionArticleStatus(
  id: number,
  action: 'publish' | 'unpublish' | 'archive',
  targetStatus: ArticleStatus,
): Promise<ArticleDetailDto> {
  const applyLocalMock = (): ArticleDetailDto => {
    const existing = buildMockArticleDetail(id)
    if (!existing) {
      throw new ApiError(`Article #${id} was not found.`, 404)
    }
    const next: ArticleDetailDto = {
      ...existing,
      status: targetStatus,
      updatedAt: new Date().toISOString(),
    }
    mockCustomArticles.set(id, next)
    return next
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${id}/status`, {
      method: 'PATCH',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: STATUS_CODES[targetStatus] }),
    })
  } catch {
    if (USE_MOCK_API) {
      return applyLocalMock()
    }
    throw new ApiError('Unable to reach the articles API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackMutationInDev(response)) {
      return applyLocalMock()
    }
    throw new ApiError(
      `Failed to ${action} article (HTTP ${response.status}).`,
      response.status,
    )
  }

  if (response.status === 204 || !contentType.includes('application/json')) {
    const existing = buildMockArticleDetail(id)
    if (existing) {
      const updated = applyLocalMock()
      emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
      return updated
    }
    const fetched = await fetchArticleById(id)
    emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
    return fetched
  }

  const payload = (await response.json()) as ExtendedBackendArticleDetailDto
  emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  return {
    ...mapBackendArticleDetail(payload),
    status: targetStatus,
  }
}

export function publishArticle(id: number): Promise<ArticleDetailDto> {
  return transitionArticleStatus(id, 'publish', 'Published')
}

export function unpublishArticle(id: number): Promise<ArticleDetailDto> {
  return transitionArticleStatus(id, 'unpublish', 'Draft')
}

export function archiveArticle(id: number): Promise<ArticleDetailDto> {
  return transitionArticleStatus(id, 'archive', 'Archived')
}

export async function fetchCategoriesAndTags(
  signal?: AbortSignal,
): Promise<CategoriesAndTagsResponse> {
  const fallbackTags = Array.from(
    new Set(getMockArticlesSnapshot().flatMap((article) => article.tags)),
  ).sort((a, b) => a.localeCompare(b))

  const fallbackCategories: ArticleCategoryRef[] = [
    ...ARTICLE_CATEGORIES,
    ...ARTICLE_SUBCATEGORIES,
  ]

  try {
    const [catRes, tagRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/categories`, {
        method: 'GET',
        headers: getAuthHeaders(),
        signal,
      }),
      fetch(`${API_BASE_URL}/api/tags`, {
        method: 'GET',
        headers: getAuthHeaders(),
        signal,
      }),
    ])

    if (!USE_MOCK_API && (!catRes.ok || !tagRes.ok)) {
      throw await parseErrorResponse(!catRes.ok ? catRes : tagRes)
    }

    let categories = USE_MOCK_API ? fallbackCategories : []
    if (catRes.ok && (catRes.headers.get('content-type') ?? '').includes('application/json')) {
      const rawCats = (await catRes.json()) as Array<{
        id?: string | number
        slug?: string
        name?: string
        label?: string
      }>
      if (Array.isArray(rawCats)) {
        categories = rawCats.map((cat) => ({
          id: String(cat.id ?? cat.slug ?? slugify(cat.name ?? cat.label ?? 'general')),
          label: cat.name ?? cat.label ?? String(cat.id ?? 'General'),
        }))
      }
    }

    let tags = USE_MOCK_API ? fallbackTags : []
    if (tagRes.ok && (tagRes.headers.get('content-type') ?? '').includes('application/json')) {
      const rawTags = (await tagRes.json()) as Array<string | { name?: string; slug?: string }>
      if (Array.isArray(rawTags)) {
        tags = rawTags
          .map((tag) => (typeof tag === 'string' ? tag : (tag.slug ?? tag.name ?? '')))
          .filter(Boolean)
      }
    }

    return { categories, tags }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    if (USE_MOCK_API) return { categories: fallbackCategories, tags: fallbackTags }
    throw error
  }
}

export async function fetchSidebarCategories(
  signal?: AbortSignal,
): Promise<SidebarCategoryDto[]> {
  try {
    const [catRes, articlesRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/categories`, {
        method: 'GET',
        headers: getAuthHeaders(),
        signal,
      }),
      fetch(`${API_BASE_URL}/api/articles?status=Published`, {
        method: 'GET',
        headers: getAuthHeaders(),
        signal,
      }).catch(() => null),
    ])

    if (!catRes.ok || !(catRes.headers.get('content-type') ?? '').includes('application/json')) {
      return []
    }

    const rawCats = (await catRes.json()) as Array<{
      id?: string | number
      slug?: string
      name?: string
      label?: string
      articleCount?: number
    }>

    if (!Array.isArray(rawCats)) {
      return []
    }

    const categories: SidebarCategoryDto[] = []
    const knownLabels = new Set<string>()

    for (const cat of rawCats) {
      const label = (cat.name ?? cat.label ?? '').trim()
      if (!label) continue
      const id = String(cat.id ?? cat.slug ?? slugify(label))
      const articleCount =
        typeof cat.articleCount === 'number' && cat.articleCount >= 0 ? cat.articleCount : 0
      categories.push({ id, label, articleCount })
      knownLabels.add(label.toLowerCase())
    }

    if (
      articlesRes &&
      articlesRes.ok &&
      (articlesRes.headers.get('content-type') ?? '').includes('application/json')
    ) {
      const rawArticles = (await articlesRes.json()) as Array<{
        category?: string
        categoryId?: number | null
        status?: ArticleStatus | number
      }>
      if (Array.isArray(rawArticles)) {
        const unlinkedCounts = new Map<string, { label: string; count: number }>()
        for (const article of rawArticles) {
          if (normalizeStatus(article.status) !== 'Published') continue
          if (article.categoryId !== null && article.categoryId !== undefined) continue
          const rawLabel = (article.category ?? '').trim()
          if (!rawLabel) continue
          const key = rawLabel.toLowerCase()
          if (knownLabels.has(key)) continue
          const existing = unlinkedCounts.get(key)
          if (existing) {
            existing.count += 1
          } else {
            unlinkedCounts.set(key, { label: rawLabel, count: 1 })
          }
        }

        const extra = Array.from(unlinkedCounts.values())
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((item) => ({
            id: item.label,
            label: item.label,
            articleCount: item.count,
          }))
        categories.push(...extra)
      }
    }

    return categories
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    return []
  }
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}

function csvEscape(value: string): string {
  const escaped = value.replace(/"/g, '""')
  return `"${escaped}"`
}

function serializeArticleForExport(
  article: ArticleDetailDto,
  format: ArticleExportFormat,
): { blob: Blob; filename: string } {
  const baseName = article.slug || `article-${article.id}`

  if (format === 'json') {
    const json = JSON.stringify(
      {
        id: article.id,
        title: article.title,
        slug: article.slug,
        category: article.category.label,
        tags: article.tags,
        status: article.status,
        author: article.author.username,
        createdAt: article.createdAt,
        updatedAt: article.updatedAt,
        content: article.content,
      },
      null,
      2,
    )
    return {
      blob: new Blob([json], { type: 'application/json;charset=utf-8' }),
      filename: `${baseName}.json`,
    }
  }

  if (format === 'csv') {
    const header = 'id,title,category,tags,status,author,createdAt,updatedAt,content'
    const row = [
      String(article.id),
      article.title,
      article.category.label,
      article.tags.join(';'),
      article.status,
      article.author.username,
      article.createdAt,
      article.updatedAt,
      article.content,
    ]
      .map(csvEscape)
      .join(',')
    return {
      blob: new Blob([`${header}\n${row}\n`], { type: 'text/csv;charset=utf-8' }),
      filename: `${baseName}.csv`,
    }
  }

  const frontmatter = [
    '---',
    `id: ${article.id}`,
    `title: "${article.title.replace(/"/g, '\\"')}"`,
    `category: "${article.category.label}"`,
    `author: "${article.author.username}"`,
    `tags: [${article.tags.map((t) => `"${t}"`).join(', ')}]`,
    `updatedAt: "${article.updatedAt}"`,
    '---',
    '',
    `# ${article.title}`,
    '',
    article.content,
    '',
  ].join('\n')

  return {
    blob: new Blob([frontmatter], { type: 'text/markdown;charset=utf-8' }),
    filename: `${baseName}.md`,
  }
}

export async function exportArticle(
  article: ArticleDetailDto,
  format: ArticleExportFormat,
): Promise<void> {
  const { blob, filename } = serializeArticleForExport(article, format)
  triggerBrowserDownload(blob, filename)
}

export async function fetchAttachmentPreview(path: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(apiFileUrl(path), { headers: getAuthHeaders('*/*'), signal })
  if (!response.ok) throw await parseErrorResponse(response)
  return response.blob()
}

export async function downloadAttachment(
  articleId: number,
  attachment: ArticleAttachmentDto,
): Promise<void> {
  const endpoint =
    attachment.downloadUrl ||
    `/api/articles/${articleId}/attachments/${attachment.id}/download`

  try {
    const response = await fetch(
      apiFileUrl(endpoint),
      {
        method: 'GET',
        headers: getAuthHeaders('*/*'),
      },
    )
    if (response.ok) {
      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/html')) {
        const blob = await response.blob()
        triggerBrowserDownload(blob, attachment.originalFileName)
        return
      }
    }
  } catch {
    // Fall through to local preview fallback
  }

  if (attachment.previewDataUrl) {
    const res = await fetch(attachment.previewDataUrl)
    const blob = await res.blob()
    triggerBrowserDownload(blob, attachment.originalFileName)
    return
  }

  if (attachment.previewContent !== undefined) {
    const blob = new Blob([attachment.previewContent], {
      type: attachment.contentType || 'text/plain;charset=utf-8',
    })
    triggerBrowserDownload(blob, attachment.originalFileName)
    return
  }

  throw new ApiError('Attachment download is currently unavailable.', 503)
}

export async function deleteAttachment(
  articleId: number,
  attachmentId: number,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(
      `${API_BASE_URL}/api/articles/${articleId}/attachments/${attachmentId}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      },
    )
  } catch {
    if (USE_MOCK_API) {
      mockDeletedAttachmentIds.add(attachmentId)
      return
    }
    throw new ApiError('Unable to reach the attachments API.', 0)
  }

  if (!response.ok) {
    if (
      USE_MOCK_API &&
      (response.status === 404 || response.status === 405 || response.status >= 500)
    ) {
      mockDeletedAttachmentIds.add(attachmentId)
      return
    }
    throw new ApiError(`Failed to delete attachment (HTTP ${response.status}).`, response.status)
  }
}
