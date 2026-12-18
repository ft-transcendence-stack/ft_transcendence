import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { ApiError } from '@/api/authApi'
import { fetchFriends, type FriendUserDto } from '@/api/friendsApi'
import {
  AVATAR_ACCEPT_ATTRIBUTE,
  deleteAvatar,
  fetchCurrentProfile,
  getStoredPresence,
  PRESENCE_CHANGE_EVENT,
  setStoredPresence,
  updateProfile,
  uploadAvatar,
  validateAvatarFile,
  type UserPresenceStatus,
  type UserProfileDto,
} from '@/api/profileApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/context/useAuth'
import { useChatAndPresenceHub } from '@/hooks/useChatAndPresenceHub'
import { cn } from '@/lib/utils'

const MAX_DISPLAY_NAME = 50
const MAX_BIO_LENGTH = 280

const PRESENCE_OPTIONS: readonly UserPresenceStatus[] = ['Online', 'Away', 'Offline'] as const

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

function formatDate(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function presenceDotColor(presence: UserPresenceStatus): string {
  if (presence === 'Online') return 'bg-emerald-500'
  if (presence === 'Away') return 'bg-amber-500'
  return 'bg-zinc-400'
}

function ProfileSkeleton() {
  return (
    <div aria-label="Loading profile" className="mx-auto w-full max-w-5xl space-y-6">
      <div className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-2 h-4 w-72" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">
          <div className="flex items-center gap-4 rounded-md border border-zinc-200 p-4 dark:border-zinc-800">
            <Skeleton className="size-16 rounded-md" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-7 w-48" />
            </div>
          </div>
          <Skeleton className="h-64 w-full rounded-md" />
        </div>
        <div className="space-y-4 lg:border-l lg:border-zinc-200 lg:pl-6 dark:lg:border-zinc-800">
          <Skeleton className="h-36 w-full rounded-md" />
          <Skeleton className="h-44 w-full rounded-md" />
        </div>
      </div>
    </div>
  )
}

export function ProfilePage() {
  const { user, updateUser } = useAuth()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previewObjectUrlRef = useRef<string | null>(null)

  const [retryNonce, setRetryNonce] = useState(0)
  const fetchKey = `${user?.id ?? 0}:${retryNonce}`

  const [profileState, setProfileState] = useState<{
    key: string
    data: UserProfileDto | null
    error: string | null
  }>({
    key: '',
    data: null,
    error: null,
  })

  const [friends, setFriends] = useState<FriendUserDto[]>([])
  const userRef = useRef(user)
  useEffect(() => {
    userRef.current = user
  })

  useEffect(() => {
    const controller = new AbortController()
    fetchCurrentProfile(controller.signal, userRef.current ?? undefined)
      .then((data) => {
        setProfileState({ key: fetchKey, data, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Unable to load profile.'
        setProfileState({ key: fetchKey, data: null, error: message })
      })

    fetchFriends(controller.signal)
      .then((list) => setFriends(list))
      .catch(() => undefined)

    return () => controller.abort()
  }, [fetchKey])

  useEffect(() => {
    return () => {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current)
      }
    }
  }, [])

  const isLoading = profileState.key !== fetchKey
  const loadError = profileState.key === fetchKey ? profileState.error : null
  const profile = profileState.key === fetchKey ? profileState.data : null

  const [hydratedKey, setHydratedKey] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [presence, setPresence] = useState<UserPresenceStatus>(() => getStoredPresence('Online'))
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null)

  useEffect(() => {
    const handlePresenceSync = (event: Event) => {
      const next = (event as CustomEvent<UserPresenceStatus>).detail
      if (next === 'Online' || next === 'Away' || next === 'Offline') {
        setPresence(next)
      }
    }
    window.addEventListener(PRESENCE_CHANGE_EVENT, handlePresenceSync)
    return () => window.removeEventListener(PRESENCE_CHANGE_EVENT, handlePresenceSync)
  }, [])

  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false)

  const [nameError, setNameError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  if (profile && hydratedKey !== fetchKey) {
    setHydratedKey(fetchKey)
    setDisplayName(profile.displayName)
    setBio(profile.bio)
    setPresence(profile.presence)
    setAvatarUrl(profile.avatarUrl)
  }

  const initialOnlineIds = useMemo(
    () => friends.filter((f) => f.isOnline).map((f) => f.id),
    [friends],
  )
  const { onlineUserIds } = useChatAndPresenceHub({
    initialOnlineUserIds: initialOnlineIds,
  })

  const handleAvatarSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setAvatarError(null)
    setSaveSuccess(null)

    const validation = validateAvatarFile(file)
    if (!validation.valid) {
      setAvatarError(validation.reason)
      return
    }

    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current)
    }
    const instantUrl = URL.createObjectURL(file)
    previewObjectUrlRef.current = instantUrl
    setLocalPreviewUrl(instantUrl)
    setUploadProgress(0)

    try {
      const result = await uploadAvatar(file, (percent) => setUploadProgress(percent))
      setAvatarUrl(result.avatarUrl)
      setLocalPreviewUrl(null)
      updateUser({ avatarUrl: result.avatarUrl })
      setSaveSuccess('Avatar updated.')
    } catch (err) {
      setLocalPreviewUrl(null)
      setAvatarError(
        err instanceof ApiError ? err.message : 'Failed to upload avatar image.',
      )
    } finally {
      setUploadProgress(null)
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current)
        previewObjectUrlRef.current = null
      }
    }
  }

  const handleRemoveAvatar = async () => {
    setAvatarError(null)
    setSaveSuccess(null)
    setIsRemovingAvatar(true)
    try {
      await deleteAvatar()
      setAvatarUrl(null)
      setLocalPreviewUrl(null)
      updateUser({ avatarUrl: null })
      setSaveSuccess('Avatar reset to default initials.')
    } catch (err) {
      setAvatarError(err instanceof ApiError ? err.message : 'Failed to remove avatar.')
    } finally {
      setIsRemovingAvatar(false)
    }
  }

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaveError(null)
    setSaveSuccess(null)

    const trimmedName = displayName.trim()
    if (trimmedName.length < 3) {
      setNameError('Display name must be at least 3 characters long.')
      return
    }
    if (trimmedName.length > MAX_DISPLAY_NAME) {
      setNameError(`Display name must be ${MAX_DISPLAY_NAME} characters or fewer.`)
      return
    }

    setNameError(null)
    setIsSaving(true)
    try {
      const updated = await updateProfile({
        displayName: trimmedName,
        bio: bio.trim(),
        presence,
      })
      setProfileState({ key: fetchKey, data: updated, error: null })
      setDisplayName(updated.displayName)
      setBio(updated.bio)
      setPresence(updated.presence)
      updateUser({
        username: updated.displayName,
        isOnline: updated.presence !== 'Offline',
      })
      setSaveSuccess('Profile changes saved.')
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Failed to save profile changes.')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading) {
    return <ProfileSkeleton />
  }

  if (loadError || !profile) {
    return (
      <section className="mx-auto w-full max-w-3xl">
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load profile</AlertTitle>
              <AlertDescription>{loadError ?? 'An unexpected error occurred.'}</AlertDescription>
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
      </section>
    )
  }

  const effectiveAvatar = localPreviewUrl ?? avatarUrl
  const isUploadingAvatar = uploadProgress !== null
  const onlineFriendsCount = friends.filter((f) => onlineUserIds.has(f.id)).length

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Profile Settings
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Manage your workspace identity, avatar, live presence status, and account metadata.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="h-5 gap-1.5 rounded-sm px-2 font-mono text-xs font-normal">
            <span className={cn('size-1.5 rounded-full', presenceDotColor(presence))} />
            <span>{presence}</span>
          </Badge>
          <Badge variant="secondary" className="h-5 rounded-sm px-2 font-mono text-xs font-normal">
            {profile.role}
          </Badge>
        </div>
      </div>

      {saveSuccess && (
        <Alert className="items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
              {saveSuccess}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setSaveSuccess(null)}
            aria-label="Dismiss notice"
          >
            <X />
          </Button>
        </Alert>
      )}

      {saveError && (
        <Alert variant="destructive">
          <AlertCircle />
          <div className="min-w-0 flex-1">
            <AlertTitle>Save failed</AlertTitle>
            <AlertDescription>{saveError}</AlertDescription>
          </div>
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Left Main Column */}
        <div className="min-w-0 space-y-5">
          {/* Avatar Panel */}
          <div className="rounded-md border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <Avatar className="size-16 rounded-md border border-zinc-200 dark:border-zinc-800">
                    {effectiveAvatar ? (
                      <AvatarImage src={effectiveAvatar} alt={displayName || profile.displayName} />
                    ) : null}
                    <AvatarFallback className="rounded-md bg-zinc-100 text-base font-semibold text-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                      {getInitials(displayName || profile.displayName)}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    aria-label={`Presence: ${presence}`}
                    className={cn(
                      'absolute -right-1 -bottom-1 size-3.5 rounded-full border-2 border-white dark:border-zinc-950',
                      presenceDotColor(presence),
                    )}
                  />
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    Profile Avatar
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-zinc-500">
                    PNG, JPG, or WEBP · Max 2 MB
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={AVATAR_ACCEPT_ATTRIBUTE}
                  onChange={handleAvatarSelected}
                  disabled={isUploadingAvatar || isRemovingAvatar}
                  aria-label="Upload avatar image"
                  className="sr-only"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isUploadingAvatar || isRemovingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploadingAvatar ? <Loader2 className="animate-spin" /> : <Upload />}
                  <span>{effectiveAvatar ? 'Change' : 'Upload'}</span>
                </Button>
                {effectiveAvatar && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isUploadingAvatar || isRemovingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                    className="text-zinc-500 hover:text-destructive"
                  >
                    {isRemovingAvatar ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    <span>Remove</span>
                  </Button>
                )}
              </div>
            </div>

            {isUploadingAvatar && (
              <div className="mt-3 space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500">
                  <span>Uploading avatar...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={uploadProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 w-full overflow-hidden rounded-xs bg-zinc-200 dark:bg-zinc-800"
                >
                  <div
                    className="h-full bg-zinc-900 transition-[width] duration-150 dark:bg-zinc-100"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {avatarError && (
              <Alert variant="destructive" className="mt-3 p-2.5">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <AlertDescription className="font-mono text-xs">{avatarError}</AlertDescription>
              </Alert>
            )}
          </div>

          {/* Profile Form */}
          <form
            onSubmit={handleSaveProfile}
            noValidate
            className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                General Information
              </h2>
            </div>

            <div className="space-y-4 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="profile-display-name">Username</Label>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {displayName.length}/{MAX_DISPLAY_NAME}
                    </span>
                  </div>
                  <Input
                    id="profile-display-name"
                    value={displayName}
                    maxLength={MAX_DISPLAY_NAME}
                    disabled={isSaving}
                    onChange={(e) => {
                      setDisplayName(e.target.value)
                      if (nameError) setNameError(null)
                    }}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? 'profile-name-error' : undefined}
                  />
                  {nameError && (
                    <p id="profile-name-error" className="font-mono text-xs text-destructive">
                      {nameError}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="profile-presence">Live presence status</Label>
                  <NativeSelect
                    id="profile-presence"
                    value={presence}
                    disabled
                    onChange={(e) => {
                      const next = e.target.value as UserPresenceStatus
                      setPresence(next)
                      setStoredPresence(next)
                    }}
                    className="w-full"
                  >
                    {PRESENCE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </NativeSelect>
                  <p className="text-xs text-zinc-500">Presence follows your live connection.</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="profile-bio">Bio &amp; Role Focus</Label>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {bio.length}/{MAX_BIO_LENGTH}
                  </span>
                </div>
                <Textarea
                  id="profile-bio"
                  value={bio}
                  maxLength={MAX_BIO_LENGTH}
                  rows={3}
                  disabled
                  placeholder="The server does not store a profile bio yet."
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-zinc-200 bg-zinc-50/70 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
              <Button type="submit" size="sm" disabled={isSaving}>
                {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
                <span>{isSaving ? 'Saving...' : 'Save changes'}</span>
              </Button>
            </div>
          </form>
        </div>

        {/* Right Metadata & Friends Sidebar */}
        <aside className="flex flex-col gap-5 lg:border-l lg:border-zinc-200 lg:pl-6 dark:lg:border-zinc-800">
          {/* Read-Only Account Metadata */}
          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                Account Metadata
              </h2>
            </div>
            <dl className="divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
              {[
                ['User ID', `usr_${String(profile.id).padStart(2, '0')}`],
                ['Handle', `@${profile.username}`],
                ['Email', profile.email],
                ['Role', profile.role],
                ['Joined', formatDate(profile.createdAtUtc)],
              ].map(([label, val]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="truncate font-mono text-xs text-zinc-900 dark:text-zinc-100">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <Separator />

          {/* Compact Friends Summary */}
          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex items-center gap-1.5">
                <Users className="size-3.5 text-zinc-500" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Friends
                </h2>
              </div>
              <span className="font-mono text-[11px] text-zinc-500">
                {onlineFriendsCount}/{friends.length} online
              </span>
            </div>

            {friends.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {friends.slice(0, 5).map((friend) => {
                  const isOnline = onlineUserIds.has(friend.id)
                  return (
                    <li
                      key={friend.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="relative shrink-0">
                          <Avatar size="sm" className="rounded-sm">
                            {friend.avatarUrl ? (
                              <AvatarImage src={friend.avatarUrl} alt={friend.displayName} />
                            ) : null}
                            <AvatarFallback className="rounded-sm bg-zinc-200 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                              {getInitials(friend.displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <span
                            aria-label={isOnline ? 'Online' : 'Offline'}
                            className={cn(
                              'absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-white dark:border-zinc-950',
                              isOnline ? 'bg-emerald-500' : 'bg-zinc-400',
                            )}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                            {friend.displayName}
                          </p>
                          <p className="truncate font-mono text-[10px] text-zinc-400">
                            @{friend.username}
                          </p>
                        </div>
                      </div>

                      <Button
                        variant="ghost"
                        size="icon-xs"
                        asChild
                        aria-label={`Message ${friend.displayName}`}
                        className="shrink-0 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        <Link to={`/chat?userId=${friend.id}`}>
                          <MessageSquare />
                        </Link>
                      </Button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="px-3.5 py-6 text-center text-xs text-zinc-500">
                No friends connected yet.
              </p>
            )}

            <div className="border-t border-zinc-200 bg-zinc-50/70 px-3.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
              <Link
                to="/friends"
                className="text-xs font-medium text-zinc-700 underline-offset-4 hover:text-zinc-950 hover:underline dark:text-zinc-300 dark:hover:text-zinc-100"
              >
                Manage friends &amp; requests →
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}
