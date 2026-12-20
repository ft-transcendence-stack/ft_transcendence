import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
} from 'lucide-react'
import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  MANAGED_ROLES,
  updateAdminUser,
  updateUserRole,
  type AdminUserDto,
  type ManagedRole,
} from '@/api/adminUsersApi'
import { ApiError } from '@/api/authApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'

const PAGE_SIZE = 10
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface UsersState {
  key: string
  items: AdminUserDto[]
  totalCount: number
  totalPages: number
  hasPreviousPage: boolean
  hasNextPage: boolean
  error: string | null
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map(part => part[0] ?? '')
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'U'
  )
}

export function AdminUsersPage() {
  const { user } = useAuth()
  const currentUserId = user?.id

  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<ManagedRole | ''>('')
  const [page, setPage] = useState(1)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const fetchKey = `${query}|${roleFilter}|${page}|${refreshNonce}`

  const [usersState, setUsersState] = useState<UsersState>({
    key: '',
    items: [],
    totalCount: 0,
    totalPages: 1,
    hasPreviousPage: false,
    hasNextPage: false,
    error: null,
  })

  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyRoleId, setBusyRoleId] = useState<number | null>(null)

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState({
    username: '',
    email: '',
    password: '',
    role: 'Member' as ManagedRole,
  })
  const [createError, setCreateError] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)

  // Edit dialog
  const [editUser, setEditUser] = useState<AdminUserDto | null>(null)
  const [editForm, setEditForm] = useState({ username: '', email: '' })
  const [editError, setEditError] = useState<string | null>(null)
  const [isSavingEdit, setIsSavingEdit] = useState(false)

  // Delete dialog
  const [userToDelete, setUserToDelete] = useState<AdminUserDto | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(queryInput.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [queryInput])

  useEffect(() => {
    const controller = new AbortController()
    fetchAdminUsers({ query, role: roleFilter, page, pageSize: PAGE_SIZE }, controller.signal)
      .then(result => {
        setUsersState({
          key: fetchKey,
          items: result.items,
          totalCount: result.totalCount,
          totalPages: result.totalPages,
          hasPreviousPage: result.hasPreviousPage,
          hasNextPage: result.hasNextPage,
          error: null,
        })
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setUsersState({
          key: fetchKey,
          items: [],
          totalCount: 0,
          totalPages: 1,
          hasPreviousPage: false,
          hasNextPage: false,
          error: error instanceof ApiError ? error.message : 'Unable to load users.',
        })
      })
    return () => controller.abort()
  }, [fetchKey, query, roleFilter, page])

  const isLoading = usersState.key !== fetchKey
  const users = usersState.items
  const loadError = usersState.key === fetchKey ? usersState.error : null

  if (user?.role !== 'Admin') {
    return (
      <Alert>
        <AlertTitle>Administrator access required</AlertTitle>
        <AlertDescription>Only administrators can manage user accounts and roles.</AlertDescription>
      </Alert>
    )
  }

  const refresh = () => setRefreshNonce(nonce => nonce + 1)

  const openCreateDialog = () => {
    setCreateForm({ username: '', email: '', password: '', role: 'Member' })
    setCreateError(null)
    setCreateOpen(true)
  }

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreateError(null)
    setNotice(null)
    setActionError(null)
    const username = createForm.username.trim()
    const email = createForm.email.trim()
    if (username.length < 3 || username.length > 50) {
      setCreateError('Username must be between 3 and 50 characters.')
      return
    }
    if (!EMAIL_PATTERN.test(email)) {
      setCreateError('Enter a valid email address.')
      return
    }
    if (createForm.password.length < 12 || createForm.password.length > 100) {
      setCreateError('Password must be between 12 and 100 characters.')
      return
    }
    setIsCreating(true)
    try {
      const created = await createAdminUser({
        username,
        email,
        password: createForm.password,
        role: createForm.role,
      })
      setCreateOpen(false)
      setNotice(`User @${created.username} created. They can sign in immediately.`)
      refresh()
    } catch (error) {
      setCreateError(error instanceof ApiError ? error.message : 'Unable to create user.')
    } finally {
      setIsCreating(false)
    }
  }

  const openEditDialog = (target: AdminUserDto) => {
    setEditUser(target)
    setEditForm({ username: target.username, email: target.email })
    setEditError(null)
  }

  const handleEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editUser) return
    setEditError(null)
    const username = editForm.username.trim()
    const email = editForm.email.trim()
    if (username.length < 3 || username.length > 50) {
      setEditError('Username must be between 3 and 50 characters.')
      return
    }
    if (!EMAIL_PATTERN.test(email)) {
      setEditError('Enter a valid email address.')
      return
    }
    setIsSavingEdit(true)
    try {
      const updated = await updateAdminUser(editUser.id, { username, email })
      setUsersState(prev => ({
        ...prev,
        items: prev.items.map(item =>
          item.id === updated.id
            ? { ...item, username: updated.username, email: updated.email }
            : item,
        ),
      }))
      setNotice(`User @${updated.username} updated.`)
      setEditUser(null)
    } catch (error) {
      setEditError(error instanceof ApiError ? error.message : 'Unable to update user.')
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleRoleChange = async (target: AdminUserDto, role: ManagedRole) => {
    if (role === target.role) return
    setNotice(null)
    setActionError(null)
    setBusyRoleId(target.id)
    try {
      const updated = await updateUserRole(target.id, role)
      setUsersState(prev => ({
        ...prev,
        items: prev.items.map(item => (item.id === updated.id ? { ...item, role: updated.role } : item)),
      }))
      setNotice('Role updated. The user must sign in again for the change to take effect.')
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Unable to update role.')
    } finally {
      setBusyRoleId(null)
    }
  }

  const handleDelete = async () => {
    if (!userToDelete) return
    setDeleteError(null)
    setIsDeleting(true)
    try {
      const deletedUsername = userToDelete.username
      await deleteAdminUser(userToDelete.id)
      setUserToDelete(null)
      setNotice(`User @${deletedUsername} deleted.`)
      if (users.length === 1 && page > 1) setPage(prev => prev - 1)
      else refresh()
    } catch (error) {
      setDeleteError(error instanceof ApiError ? error.message : 'Unable to delete user.')
    } finally {
      setIsDeleting(false)
    }
  }

  const start = usersState.totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const end = Math.min(page * PAGE_SIZE, usersState.totalCount)

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              User Management
            </h1>
            <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-mono text-xs">
              {usersState.totalCount} {usersState.totalCount === 1 ? 'user' : 'users'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            View, create, edit, change roles for, and delete workspace accounts. Administrators have
            full access; Moderators can remove comments; Members manage their own drafts and content.
          </p>
        </div>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus />
          <span>Create User</span>
        </Button>
      </div>

      {notice && (
        <Alert className="items-center justify-between py-2.5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <AlertDescription>{notice}</AlertDescription>
          </div>
        </Alert>
      )}
      {actionError && (
        <Alert variant="destructive">
          <AlertCircle />
          <div>
            <AlertTitle>Action failed</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </div>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-md">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
          />
          <Input
            id="admin-users-search"
            value={queryInput}
            onChange={event => setQueryInput(event.target.value)}
            placeholder="Search by username or email..."
            aria-label="Search users"
            className="pr-8 pl-8"
          />
          {queryInput && (
            <button
              type="button"
              onClick={() => setQueryInput('')}
              aria-label="Clear user search"
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              ×
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="admin-role-filter" className="font-mono text-xs text-zinc-500">
            Role
          </Label>
          <NativeSelect
            id="admin-role-filter"
            aria-label="Filter by role"
            value={roleFilter}
            onChange={event => {
              setRoleFilter(event.target.value as ManagedRole | '')
              setPage(1)
            }}
            className="h-8 min-w-32 text-xs"
          >
            <option value="">All roles</option>
            {MANAGED_ROLES.map(role => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {loadError && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load users</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={refresh}>
            <RotateCcw />
            Retry
          </Button>
        </Alert>
      )}

      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm" aria-label="Workspace users">
            <thead className="border-b border-zinc-200 bg-zinc-50 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
              <tr>
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Content</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Joined</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, index) => (
                  <tr key={index}>
                    <td className="px-4 py-3"><Skeleton className="h-8 w-48" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-8 w-28" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-24" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-5 w-16" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
                    <td className="px-4 py-3"><Skeleton className="ml-auto h-7 w-28" /></td>
                  </tr>
                ))
              ) : users.length > 0 ? (
                users.map(item => {
                  const isSelf = item.id === currentUserId
                  const isBusy = busyRoleId === item.id
                  return (
                    <tr
                      key={item.id}
                      data-user-id={item.id}
                      className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar className="size-8 rounded-md">
                            {item.avatarUrl ? (
                              <AvatarImage src={item.avatarUrl} alt={item.username} />
                            ) : null}
                            <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                              {getInitials(item.username)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                                {item.username}
                              </span>
                              {isSelf && (
                                <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal">
                                  You
                                </Badge>
                              )}
                            </div>
                            <p className="truncate font-mono text-xs text-zinc-500">{item.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <NativeSelect
                          aria-label={`Role for ${item.username}`}
                          value={item.role}
                          disabled={isSelf || isBusy || isLoading}
                          title={isSelf ? 'You cannot change your own role.' : undefined}
                          onChange={event =>
                            void handleRoleChange(item, event.target.value as ManagedRole)
                          }
                          className="h-8 min-w-32 text-xs"
                        >
                          {MANAGED_ROLES.map(role => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </NativeSelect>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {item.articleCount} articles · {item.commentCount} comments
                      </td>
                      <td className="px-4 py-3">
                        {item.isOnline ? (
                          <Badge variant="outline" className="h-5 gap-1.5 rounded-sm px-1.5 font-mono text-[11px] font-normal">
                            <span className="size-1.5 rounded-full bg-emerald-500" />
                            Online
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="h-5 gap-1.5 rounded-sm px-1.5 font-mono text-[11px] font-normal text-zinc-500">
                            <span className="size-1.5 rounded-full bg-zinc-400" />
                            Offline
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                        {formatDate(item.createdAtUtc)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => openEditDialog(item)}
                            aria-label={`Edit ${item.username}`}
                          >
                            <Pencil />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setDeleteError(null)
                              setUserToDelete(item)
                            }}
                            disabled={isSelf}
                            title={isSelf ? 'You cannot delete your own account.' : undefined}
                            aria-label={`Delete ${item.username}`}
                            className="text-zinc-500 hover:text-destructive"
                          >
                            <Trash2 />
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <UserCog className="mx-auto size-5 text-zinc-400" />
                    <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      No users found
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Try a different search term or role filter.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50/60 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
          <p className="font-mono text-xs text-zinc-500">
            {usersState.totalCount === 0
              ? 'Showing 0 of 0 users'
              : `Showing ${start}–${end} of ${usersState.totalCount} users`}
          </p>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-zinc-500">
              Page {page} / {Math.max(usersState.totalPages, 1)}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(prev => Math.max(1, prev - 1))}
                disabled={isLoading || !usersState.hasPreviousPage}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(prev => prev + 1)}
                disabled={isLoading || !usersState.hasNextPage}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-md border border-zinc-200 bg-zinc-50/70 p-3 text-xs leading-5 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-zinc-400" />
        <p>
          Role changes take effect after the affected user signs in again. Administrators cannot
          change their own role or delete their own account, and the last administrator cannot be
          deleted.
        </p>
      </div>

      {/* Create user dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={open => {
          if (isCreating) return
          setCreateOpen(open)
          if (!open) setCreateError(null)
        }}
      >
        <DialogContent className="w-[min(28rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Create user</DialogTitle>
            <DialogDescription>
              Add a workspace account and choose its initial role. Share the password securely.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} noValidate className="flex flex-col gap-3.5 px-4 py-4">
            {createError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{createError}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-user-username">Username</Label>
              <Input
                id="admin-user-username"
                value={createForm.username}
                onChange={event => setCreateForm(prev => ({ ...prev, username: event.target.value }))}
                autoComplete="off"
                disabled={isCreating}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-user-email">Email</Label>
              <Input
                id="admin-user-email"
                type="email"
                value={createForm.email}
                onChange={event => setCreateForm(prev => ({ ...prev, email: event.target.value }))}
                autoComplete="off"
                disabled={isCreating}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-user-password">Password</Label>
              <Input
                id="admin-user-password"
                type="password"
                value={createForm.password}
                onChange={event => setCreateForm(prev => ({ ...prev, password: event.target.value }))}
                autoComplete="new-password"
                disabled={isCreating}
              />
              <p className="font-mono text-[11px] text-zinc-400">12–100 characters</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-user-role">Role</Label>
              <NativeSelect
                id="admin-user-role"
                value={createForm.role}
                onChange={event =>
                  setCreateForm(prev => ({ ...prev, role: event.target.value as ManagedRole }))
                }
                disabled={isCreating}
              >
                {MANAGED_ROLES.map(role => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <DialogFooter className="px-0 pb-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={isCreating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating}>
                {isCreating && <Loader2 className="animate-spin" />}
                {isCreating ? 'Creating...' : 'Create User'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit user dialog */}
      <Dialog
        open={Boolean(editUser)}
        onOpenChange={open => {
          if (isSavingEdit) return
          if (!open) setEditUser(null)
        }}
      >
        <DialogContent className="w-[min(28rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Edit user</DialogTitle>
            <DialogDescription>
              Update @{editUser?.username}&apos;s username and email address.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} noValidate className="flex flex-col gap-3.5 px-4 py-4">
            {editError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{editError}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-edit-username">Username</Label>
              <Input
                id="admin-edit-username"
                value={editForm.username}
                onChange={event => setEditForm(prev => ({ ...prev, username: event.target.value }))}
                disabled={isSavingEdit}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-edit-email">Email</Label>
              <Input
                id="admin-edit-email"
                type="email"
                value={editForm.email}
                onChange={event => setEditForm(prev => ({ ...prev, email: event.target.value }))}
                disabled={isSavingEdit}
              />
            </div>
            <DialogFooter className="px-0 pb-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditUser(null)}
                disabled={isSavingEdit}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingEdit}>
                {isSavingEdit && <Loader2 className="animate-spin" />}
                {isSavingEdit ? 'Saving...' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete user dialog */}
      <Dialog
        open={Boolean(userToDelete)}
        onOpenChange={open => {
          if (isDeleting) return
          if (!open) {
            setUserToDelete(null)
            setDeleteError(null)
          }
        }}
      >
        <DialogContent className="w-[min(28rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Delete user</DialogTitle>
            <DialogDescription>
              @{userToDelete?.username} · {userToDelete?.email}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-4 py-4">
            {deleteError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{deleteError}</AlertDescription>
              </Alert>
            )}
            <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              This permanently deletes the account and all content it owns:{' '}
              <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                {userToDelete?.articleCount ?? 0} articles
              </strong>{' '}
              and{' '}
              <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                {userToDelete?.commentCount ?? 0} comments
              </strong>
              , plus uploads, messages, friendships, API keys, and notifications. This action cannot
              be undone.
            </p>
            <DialogFooter className="px-0 pb-0">
              <Button
                variant="outline"
                onClick={() => setUserToDelete(null)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => void handleDelete()} disabled={isDeleting}>
                {isDeleting && <Loader2 className="animate-spin" />}
                {isDeleting ? 'Deleting...' : 'Delete User'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
