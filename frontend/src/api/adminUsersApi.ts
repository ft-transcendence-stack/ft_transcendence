import {
  ApiError,
  formatUserRole,
  getStoredToken,
  parseErrorResponse,
} from '@/api/authApi'
import { API_BASE_URL, apiFileUrl } from '@/api/config'

export type ManagedRole = 'Member' | 'Moderator' | 'Admin'

export const ROLE_VALUES: Record<ManagedRole, number> = {
  Member: 1,
  Moderator: 2,
  Admin: 3,
}

export const MANAGED_ROLES: readonly ManagedRole[] = ['Member', 'Moderator', 'Admin']

export interface AdminUserDto {
  id: number
  username: string
  email: string
  avatarUrl: string | null
  role: ManagedRole
  isOnline: boolean
  createdAtUtc: string
  articleCount: number
  commentCount: number
}

export interface PagedAdminUsers {
  items: AdminUserDto[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
  hasPreviousPage: boolean
  hasNextPage: boolean
}

interface RawAdminUser {
  id: number
  username: string
  email: string
  avatarUrl?: string | null
  role: number | string
  isOnline: boolean
  createdAtUtc: string
  articleCount?: number
  commentCount?: number
}

function mapUser(raw: RawAdminUser): AdminUserDto {
  return {
    id: raw.id,
    username: raw.username,
    email: raw.email,
    avatarUrl: raw.avatarUrl ? apiFileUrl(raw.avatarUrl) : null,
    role: formatUserRole(raw.role),
    isOnline: Boolean(raw.isOnline),
    createdAtUtc: raw.createdAtUtc,
    articleCount: raw.articleCount ?? 0,
    commentCount: raw.commentCount ?? 0,
  }
}

function authHeaders(withJson = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (withJson) headers['Content-Type'] = 'application/json'
  const token = getStoredToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

async function request<T>(path: string, init: RequestInit, fallback: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: { ...authHeaders(Boolean(init.body)), ...(init.headers ?? {}) } })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(fallback, 0)
  }
  if (!response.ok) throw await parseErrorResponse(response, fallback)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export async function fetchAdminUsers(
  params: { query?: string; role?: ManagedRole | ''; page?: number; pageSize?: number },
  signal?: AbortSignal,
): Promise<PagedAdminUsers> {
  const search = new URLSearchParams()
  const query = params.query?.trim()
  if (query) search.set('query', query)
  if (params.role) search.set('role', String(ROLE_VALUES[params.role]))
  search.set('page', String(params.page ?? 1))
  search.set('pageSize', String(params.pageSize ?? 10))
  const raw = await request<{
    items: RawAdminUser[]
    totalCount: number
    page: number
    pageSize: number
    totalPages: number
    hasPreviousPage: boolean
    hasNextPage: boolean
  }>(`/api/users/admin?${search.toString()}`, { method: 'GET', signal }, 'Unable to load users.')
  return {
    items: raw.items.map(mapUser),
    totalCount: raw.totalCount,
    page: raw.page,
    pageSize: raw.pageSize,
    totalPages: raw.totalPages,
    hasPreviousPage: raw.hasPreviousPage,
    hasNextPage: raw.hasNextPage,
  }
}

export async function createAdminUser(dto: {
  username: string
  email: string
  password: string
  role: ManagedRole
}): Promise<AdminUserDto> {
  const raw = await request<RawAdminUser>(
    '/api/users',
    {
      method: 'POST',
      body: JSON.stringify({
        username: dto.username,
        email: dto.email,
        password: dto.password,
        role: ROLE_VALUES[dto.role],
      }),
    },
    'Unable to create user.',
  )
  return mapUser(raw)
}

export async function updateAdminUser(
  id: number,
  dto: { username: string; email: string },
): Promise<AdminUserDto> {
  const raw = await request<RawAdminUser>(
    `/api/users/${id}`,
    { method: 'PUT', body: JSON.stringify(dto) },
    'Unable to update user.',
  )
  return mapUser(raw)
}

export async function updateUserRole(id: number, role: ManagedRole): Promise<AdminUserDto> {
  const raw = await request<RawAdminUser>(
    `/api/users/${id}/role`,
    { method: 'PATCH', body: JSON.stringify({ role: ROLE_VALUES[role] }) },
    'Unable to update role.',
  )
  return mapUser(raw)
}

export async function deleteAdminUser(id: number): Promise<void> {
  await request<void>(`/api/users/${id}`, { method: 'DELETE' }, 'Unable to delete user.')
}
