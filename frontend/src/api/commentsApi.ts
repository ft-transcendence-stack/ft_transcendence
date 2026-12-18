import { ApiError, getStoredToken } from '@/api/authApi'
import { API_BASE_URL, USE_MOCK_API } from '@/api/config'

export interface CommentDto {
  id: number
  articleId: number
  authorId: number
  authorUsername: string
  authorAvatarUrl?: string | null
  content: string
  createdAtUtc: string
  updatedAtUtc: string | null
}

export interface CreateCommentRequestDto {
  content: string
}

export interface UpdateCommentRequestDto {
  content: string
}

interface CommentAuthorFallback {
  id: number
  username: string
  avatarUrl?: string | null
}


function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString()
}

let nextMockCommentId = 5000

const mockCommentStore = new Map<number, CommentDto[]>([
  [
    101,
    [
      {
        id: 4001,
        articleId: 101,
        authorId: 3,
        authorUsername: 'Omar Haddad',
        authorAvatarUrl: null,
        content:
          'Confirmed `docker compose up --build` works cleanly on Linux with Docker Engine 27. Worth noting that port 5432 must be free if a local postgres service is already running.',
        createdAtUtc: minutesAgo(95),
        updatedAtUtc: null,
      },
      {
        id: 4002,
        articleId: 101,
        authorId: 2,
        authorUsername: 'Sara Chen',
        authorAvatarUrl: null,
        content:
          'Good call—I attached `docker-compose.override.yml` below for local development overrides.',
        createdAtUtc: minutesAgo(42),
        updatedAtUtc: null,
      },
      {
        id: 4003,
        articleId: 101,
        authorId: 1,
        authorUsername: 'Yaman Alrifai',
        authorAvatarUrl: null,
        content:
          'Verified the Nginx `/hub/` upgrade headers pass SignalR WebSockets cleanly in local dev.',
        createdAtUtc: minutesAgo(14),
        updatedAtUtc: null,
      },
    ],
  ],
  [
    102,
    [
      {
        id: 4010,
        articleId: 102,
        authorId: 4,
        authorUsername: 'Tariq Mansour',
        authorAvatarUrl: null,
        content:
          'Remember that `JoinArticleRoom` expects `articleId` as a string so the group key matches `article_${articleId}` on `NotificationHub`.',
        createdAtUtc: minutesAgo(64),
        updatedAtUtc: null,
      },
    ],
  ],
])

function getMockCommentsForArticle(articleId: number): CommentDto[] {
  const existing = mockCommentStore.get(articleId)
  if (existing) return [...existing]
  if (articleId === 112 || articleId === 113) {
    return []
  }
  const seeded: CommentDto[] = [
    {
      id: articleId * 100 + 1,
      articleId,
      authorId: 2,
      authorUsername: 'Sara Chen',
      authorAvatarUrl: null,
      content: 'Reviewed and verified against the current main branch.',
      createdAtUtc: minutesAgo(180),
      updatedAtUtc: null,
    },
  ]
  mockCommentStore.set(articleId, seeded)
  return [...seeded]
}

function getHeaders(withJsonBody = false): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json'
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

function shouldFallbackInDev(response: Response): boolean {
  if (!USE_MOCK_API) return false
  const contentType = response.headers.get('content-type') ?? ''
  if (response.status === 404 || response.status === 405) return true
  if (response.status >= 500 && !contentType.includes('application/json')) return true
  return false
}

export async function fetchArticleComments(
  articleId: number,
  signal?: AbortSignal,
): Promise<CommentDto[]> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${articleId}/comments`, {
      method: 'GET',
      headers: getHeaders(),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    if (USE_MOCK_API) {
      return getMockCommentsForArticle(articleId)
    }
    throw new ApiError('Unable to reach the comments API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return getMockCommentsForArticle(articleId)
    }
    throw new ApiError(`Failed to load comments (HTTP ${response.status}).`, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      return getMockCommentsForArticle(articleId)
    }
    throw new ApiError('Unexpected response format from comments API.', response.status)
  }

  return (await response.json()) as CommentDto[]
}

export async function createArticleComment(
  articleId: number,
  dto: CreateCommentRequestDto,
  authorFallback?: CommentAuthorFallback,
): Promise<CommentDto> {
  const createLocalMock = (): CommentDto => {
    const comment: CommentDto = {
      id: ++nextMockCommentId,
      articleId,
      authorId: authorFallback?.id ?? 1,
      authorUsername: authorFallback?.username ?? 'Yaman Alrifai',
      authorAvatarUrl: authorFallback?.avatarUrl ?? null,
      content: dto.content.trim(),
      createdAtUtc: new Date().toISOString(),
      updatedAtUtc: null,
    }
    const list = getMockCommentsForArticle(articleId)
    mockCommentStore.set(articleId, [...list, comment])
    return comment
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/articles/${articleId}/comments`, {
      method: 'POST',
      headers: getHeaders(true),
      body: JSON.stringify(dto),
    })
  } catch {
    if (USE_MOCK_API) {
      return createLocalMock()
    }
    throw new ApiError('Unable to reach the comments API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return createLocalMock()
    }
    let message = `Failed to post comment (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string }
        message = body.message ?? message
      } catch {
        // Keep default message
      }
    }
    throw new ApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      return createLocalMock()
    }
    throw new ApiError('Unexpected response format from comments API.', response.status)
  }

  return (await response.json()) as CommentDto
}

export async function updateArticleComment(
  articleId: number,
  commentId: number,
  dto: UpdateCommentRequestDto,
): Promise<CommentDto> {
  const updateLocalMock = (): CommentDto => {
    const list = getMockCommentsForArticle(articleId)
    const now = new Date().toISOString()
    let updated: CommentDto | null = null
    const next = list.map((item) => {
      if (item.id !== commentId) return item
      updated = { ...item, content: dto.content.trim(), updatedAtUtc: now }
      return updated
    })
    mockCommentStore.set(articleId, next)
    if (!updated) {
      throw new ApiError('Comment not found.', 404)
    }
    return updated
  }

  let response: Response
  try {
    response = await fetch(
      `${API_BASE_URL}/api/comments/${commentId}`,
      {
        method: 'PUT',
        headers: getHeaders(true),
        body: JSON.stringify(dto),
      },
    )
  } catch {
    if (USE_MOCK_API) {
      return updateLocalMock()
    }
    throw new ApiError('Unable to reach the comments API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      return updateLocalMock()
    }
    throw new ApiError(`Failed to update comment (HTTP ${response.status}).`, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (USE_MOCK_API) {
      return updateLocalMock()
    }
    throw new ApiError('Unexpected response format from comments API.', response.status)
  }

  return (await response.json()) as CommentDto
}

export async function deleteArticleComment(
  articleId: number,
  commentId: number,
): Promise<void> {
  const deleteLocalMock = () => {
    const list = getMockCommentsForArticle(articleId)
    mockCommentStore.set(
      articleId,
      list.filter((item) => item.id !== commentId),
    )
  }

  let response: Response
  try {
    response = await fetch(
      `${API_BASE_URL}/api/comments/${commentId}`,
      {
        method: 'DELETE',
        headers: getHeaders(),
      },
    )
  } catch {
    if (USE_MOCK_API) {
      deleteLocalMock()
      return
    }
    throw new ApiError('Unable to reach the comments API.', 0)
  }

  if (!response.ok) {
    if (shouldFallbackInDev(response)) {
      deleteLocalMock()
      return
    }
    throw new ApiError(`Failed to delete comment (HTTP ${response.status}).`, response.status)
  }
}
