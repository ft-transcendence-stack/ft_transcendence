import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { ApiError } from '@/api/authApi'
import {
  acceptFriendRequest,
  declineOrCancelFriendRequest,
  fetchFriendRequests,
  fetchFriends,
  removeFriend,
  searchUsers,
  sendFriendRequest,
  type DiscoverUserDto,
  type FriendRequestDto,
  type FriendUserDto,
} from '@/api/friendsApi'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'
import { useChatAndPresenceHub } from '@/hooks/useChatAndPresenceHub'
import { cn } from '@/lib/utils'

const FRIENDS_TABS = [
  { id: 'friends', label: 'All Friends' },
  { id: 'requests', label: 'Pending Requests' },
  { id: 'discover', label: 'Find Users' },
] as const

type FriendsTab = (typeof FRIENDS_TABS)[number]['id']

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
  const ts = new Date(isoDate).getTime()
  if (Number.isNaN(ts)) return isoDate
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
      {Array.from({ length: rows }).map((_, idx) => (
        <li key={idx} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-md" />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-44" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-7 w-20" />
          </div>
        </li>
      ))}
    </ul>
  )
}

export function FriendsPage() {
  const { user } = useAuth()
  const currentUserId = user?.id
  const [activeTab, setActiveTab] = useState<FriendsTab>('friends')
  const tabId = useId()
  const tabButtons = useRef<Partial<Record<FriendsTab, HTMLButtonElement | null>>>({})
  const [friendFilter, setFriendFilter] = useState('')
  const [discoverQuery, setDiscoverQuery] = useState('')
  const [debouncedDiscover, setDebouncedDiscover] = useState('')

  const [refreshNonce, setRefreshNonce] = useState(0)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [friendToRemove, setFriendToRemove] = useState<FriendUserDto | null>(null)

  function activateTab(tab: FriendsTab) {
    setActiveTab(tab)
    tabButtons.current[tab]?.focus()
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return

    const last = FRIENDS_TABS.length - 1
    let nextIndex: number
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = index === 0 ? last : index - 1
        break
      case 'ArrowRight':
        nextIndex = index === last ? 0 : index + 1
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = last
        break
      default:
        return
    }
    event.preventDefault()
    activateTab(FRIENDS_TABS[nextIndex].id)
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedDiscover(discoverQuery.trim())
    }, 220)
    return () => window.clearTimeout(timer)
  }, [discoverQuery])

  // Load friends + requests
  const listKey = String(refreshNonce)
  const [friendsData, setFriendsData] = useState<{
    key: string
    friends: FriendUserDto[]
    requests: FriendRequestDto[]
    error: string | null
  }>({
    key: '',
    friends: [],
    requests: [],
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchFriends(controller.signal), fetchFriendRequests(controller.signal)])
      .then(([friendsList, requestsList]) => {
        setFriendsData({
          key: listKey,
          friends: friendsList,
          requests: requestsList,
          error: null,
        })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Unable to load friends data.'
        setFriendsData({ key: listKey, friends: [], requests: [], error: message })
      })

    return () => controller.abort()
  }, [listKey])

  // Load user discovery results when on discover tab
  const discoverKey = `${debouncedDiscover}:${refreshNonce}`
  const [discoverState, setDiscoverState] = useState<{
    key: string
    items: DiscoverUserDto[]
    error: string | null
  }>({
    key: '',
    items: [],
    error: null,
  })

  useEffect(() => {
    if (activeTab !== 'discover' || friendsData.key !== listKey) return
    const controller = new AbortController()
    searchUsers(debouncedDiscover, controller.signal, friendsData.friends, friendsData.requests, currentUserId)
      .then((items) => {
        setDiscoverState({ key: discoverKey, items, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Unable to search users.'
        setDiscoverState({ key: discoverKey, items: [], error: message })
      })
    return () => controller.abort()
  }, [activeTab, debouncedDiscover, discoverKey, friendsData, listKey, currentUserId])

  const isLoadingFriends = friendsData.key !== listKey
  const friends = friendsData.friends
  const requests = friendsData.requests
  const loadError = friendsData.key === listKey ? friendsData.error : null

  const isLoadingDiscover = activeTab === 'discover' && discoverState.key !== discoverKey
  const discoverUsers = discoverState.key === discoverKey ? discoverState.items : []
  const discoverError = discoverState.key === discoverKey ? discoverState.error : null

  const initialOnlineIds = useMemo(
    () => friends.filter((f) => f.isOnline).map((f) => f.id),
    [friends],
  )
  const { onlineUserIds } = useChatAndPresenceHub({
    initialOnlineUserIds: initialOnlineIds,
  })

  const filteredFriends = useMemo(() => {
    const q = friendFilter.trim().toLowerCase()
    if (!q) return friends
    return friends.filter(
      (f) =>
        f.displayName.toLowerCase().includes(q) ||
        f.username.toLowerCase().includes(q) ||
        f.email.toLowerCase().includes(q),
    )
  }, [friendFilter, friends])

  const incomingRequests = useMemo(
    () => requests.filter((r) => r.direction === 'incoming'),
    [requests],
  )
  const outgoingRequests = useMemo(
    () => requests.filter((r) => r.direction === 'outgoing'),
    [requests],
  )

  const onlineFriendsCount = friends.filter((f) => onlineUserIds.has(f.id)).length

  const triggerRefresh = () => setRefreshNonce((n) => n + 1)

  const handleAccept = async (requestId: number) => {
    setActionError(null)
    setBusyKey(`accept-${requestId}`)
    try {
      await acceptFriendRequest(requestId)
      triggerRefresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to accept request.')
    } finally {
      setBusyKey(null)
    }
  }

  const handleDeclineOrCancel = async (requestId: number, direction: FriendRequestDto['direction']) => {
    setActionError(null)
    setBusyKey(`decline-${requestId}`)
    try {
      await declineOrCancelFriendRequest(requestId, direction)
      triggerRefresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update request.')
    } finally {
      setBusyKey(null)
    }
  }

  const handleSendRequest = async (userId: number) => {
    setActionError(null)
    setBusyKey(`add-${userId}`)
    try {
      await sendFriendRequest(userId)
      triggerRefresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to send friend request.')
    } finally {
      setBusyKey(null)
    }
  }

  const handleConfirmRemove = async () => {
    if (!friendToRemove) return
    setActionError(null)
    setBusyKey(`remove-${friendToRemove.id}`)
    try {
      await removeFriend(friendToRemove.id)
      setFriendToRemove(null)
      triggerRefresh()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to remove friend.')
      setFriendToRemove(null)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Friends
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Connect with teammates, view live presence status, and jump straight into direct chat.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="h-5 gap-1.5 rounded-sm px-2 font-mono text-xs font-normal">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            <span>{onlineFriendsCount} online</span>
          </Badge>
          <Badge variant="secondary" className="h-5 rounded-sm px-2 font-mono text-xs font-normal">
            {friends.length} {friends.length === 1 ? 'friend' : 'friends'}
          </Badge>
        </div>
      </div>

      {/* Tabs Bar */}
      <div
        role="tablist"
        aria-label="Friends sections"
        className="flex flex-wrap items-center gap-1 border-b border-zinc-200 pb-2 dark:border-zinc-800"
      >
        {FRIENDS_TABS.map((tab, index) => {
          const isActive = activeTab === tab.id
          const count = { friends: friends.length, requests: requests.length, discover: null }[tab.id]
          return (
            <button
              key={tab.id}
              ref={(button) => { tabButtons.current[tab.id] = button }}
              id={`${tabId}-${tab.id}-tab`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`${tabId}-${tab.id}-panel`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => activateTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-500',
                isActive
                  ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50'
                  : 'text-zinc-600 hover:bg-zinc-100/70 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100',
              )}
            >
              <span>{tab.label}</span>
              {count !== null && (
                <span className="rounded-sm bg-zinc-200/80 px-1.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-700/80 dark:text-zinc-200">
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {actionError && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <AlertDescription>{actionError}</AlertDescription>
          </div>
          <Button variant="ghost" size="icon-xs" onClick={() => setActionError(null)}>
            <X />
          </Button>
        </Alert>
      )}

      {loadError && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load friends</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={triggerRefresh}>
            <RotateCcw />
            Retry
          </Button>
        </Alert>
      )}

      {/* Tab 1: All Friends */}
      <div
        id={`${tabId}-friends-panel`}
        role="tabpanel"
        aria-labelledby={`${tabId}-friends-tab`}
        hidden={activeTab !== 'friends'}
        tabIndex={0}
        className="space-y-3"
      >
          <div className="relative max-w-sm">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
            />
            <Input
              value={friendFilter}
              onChange={(e) => setFriendFilter(e.target.value)}
              placeholder="Filter friends by name or handle..."
              aria-label="Filter friends"
              className="pr-8 pl-8"
            />
            {friendFilter && (
              <button
                type="button"
                onClick={() => setFriendFilter('')}
                aria-label="Clear filter"
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            {isLoadingFriends ? (
              <ListSkeleton rows={4} />
            ) : filteredFriends.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {filteredFriends.map((friend) => {
                  const isOnline = onlineUserIds.has(friend.id)
                  return (
                    <li
                      key={friend.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="relative shrink-0">
                          <Avatar className="size-9 rounded-md">
                            {friend.avatarUrl ? (
                              <AvatarImage src={friend.avatarUrl} alt={friend.displayName} />
                            ) : null}
                            <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                              {getInitials(friend.displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <span
                            aria-label={isOnline ? 'Online' : 'Offline'}
                            className={cn(
                              'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-white dark:border-zinc-950',
                              isOnline ? 'bg-emerald-500' : 'bg-zinc-400',
                            )}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {friend.displayName}
                            </span>
                            <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal">
                              {friend.role}
                            </Badge>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-zinc-500">
                            <span>@{friend.username}</span>
                            <span className="text-zinc-300 dark:text-zinc-700">·</span>
                            <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                              {isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/chat?userId=${friend.id}`}>
                            <MessageSquare />
                            <span>Message</span>
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setFriendToRemove(friend)}
                          className="text-zinc-500 hover:text-destructive"
                        >
                          <UserMinus />
                          <span>Remove</span>
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Users className="size-6 text-zinc-400" />
                <p className="mt-2.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {friendFilter ? 'No matching friends' : 'No friends yet'}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  {friendFilter
                    ? 'Try a different name or handle.'
                    : 'Use Find Users to discover teammates and send friend requests.'}
                </p>
                {!friendFilter && (
                  <Button
                    variant="outline"
                    size="sm"
                     onClick={() => activateTab('discover')}
                    className="mt-3"
                  >
                    <UserPlus />
                    Find Users
                  </Button>
                )}
              </div>
            )}
          </div>
      </div>

      {/* Tab 2: Pending Requests */}
      <div
        id={`${tabId}-requests-panel`}
        role="tabpanel"
        aria-labelledby={`${tabId}-requests-tab`}
        hidden={activeTab !== 'requests'}
        tabIndex={0}
        className={activeTab === 'requests' ? 'grid gap-4 lg:grid-cols-2' : 'hidden'}
      >
          {/* Incoming */}
          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
              <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Incoming Requests
              </h2>
              <span className="font-mono text-xs text-zinc-500">{incomingRequests.length}</span>
            </div>

            {isLoadingFriends ? (
              <ListSkeleton rows={2} />
            ) : incomingRequests.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {incomingRequests.map((req) => (
                  <li
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar className="size-8 rounded-md">
                        <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                          {getInitials(req.user.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {req.user.displayName}
                        </p>
                        <p className="font-mono text-xs text-zinc-500">
                          @{req.user.username} · {formatRelativeTime(req.createdAtUtc)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        size="xs"
                        disabled={busyKey !== null}
                        onClick={() => void handleAccept(req.id)}
                      >
                        {busyKey === `accept-${req.id}` ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Check />
                        )}
                        Accept
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={busyKey !== null}
                         onClick={() => void handleDeclineOrCancel(req.id, req.direction)}
                      >
                        {busyKey === `decline-${req.id}` ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <X />
                        )}
                        Decline
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-10 text-center text-xs text-zinc-500">
                No incoming friend requests.
              </p>
            )}
          </div>

          {/* Outgoing */}
          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
              <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Outgoing Requests
              </h2>
              <span className="font-mono text-xs text-zinc-500">{outgoingRequests.length}</span>
            </div>

            {isLoadingFriends ? (
              <ListSkeleton rows={2} />
            ) : outgoingRequests.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {outgoingRequests.map((req) => (
                  <li
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar className="size-8 rounded-md">
                        <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                          {getInitials(req.user.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {req.user.displayName}
                        </p>
                        <p className="font-mono text-xs text-zinc-500">
                          @{req.user.username} · Sent {formatRelativeTime(req.createdAtUtc)}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="outline"
                      size="xs"
                      disabled={busyKey !== null}
                       onClick={() => void handleDeclineOrCancel(req.id, req.direction)}
                    >
                      {busyKey === `decline-${req.id}` ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <X />
                      )}
                      Cancel
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-10 text-center text-xs text-zinc-500">
                No outgoing requests pending.
              </p>
            )}
          </div>
      </div>

      {/* Tab 3: Find Users */}
      <div
        id={`${tabId}-discover-panel`}
        role="tabpanel"
        aria-labelledby={`${tabId}-discover-tab`}
        hidden={activeTab !== 'discover'}
        tabIndex={0}
        className="space-y-3"
      >
          <div className="relative max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
            />
            <Input
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="Search teammates by display name, handle, or email..."
              aria-label="Search users"
              className="pr-8 pl-8"
            />
            {discoverQuery && (
              <button
                type="button"
                onClick={() => setDiscoverQuery('')}
                aria-label="Clear user search"
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {discoverError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{discoverError}</AlertDescription>
            </Alert>
          )}

          <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            {isLoadingDiscover ? (
              <ListSkeleton rows={4} />
            ) : discoverUsers.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {discoverUsers.map((person) => (
                  <li
                    key={person.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar className="size-8 rounded-md">
                        <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                          {getInitials(person.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {person.displayName}
                          </span>
                          <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal">
                            {person.role}
                          </Badge>
                        </div>
                        <p className="font-mono text-xs text-zinc-500">
                          @{person.username} · {person.email}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {person.relationship === 'friends' && (
                        <Badge
                          variant="secondary"
                          className="h-7 gap-1.5 rounded-md px-2.5 font-mono text-xs font-normal"
                        >
                          <UserCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          Friends
                        </Badge>
                      )}
                      {person.relationship === 'outgoing_request' && (
                        <Button variant="outline" size="sm" disabled>
                          <Clock />
                          Request Sent
                        </Button>
                      )}
                      {person.relationship === 'incoming_request' && person.requestId && (
                        <Button
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleAccept(person.requestId!)}
                        >
                          {busyKey === `accept-${person.requestId}` ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <Check />
                          )}
                          Accept Request
                        </Button>
                      )}
                      {person.relationship === 'none' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleSendRequest(person.id)}
                        >
                          {busyKey === `add-${person.id}` ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <UserPlus />
                          )}
                          Add Friend
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-12 text-center text-xs text-zinc-500">
                No users matched &ldquo;{debouncedDiscover}&rdquo;.
              </p>
            )}
          </div>
      </div>

      {/* Remove Friend Confirmation Dialog */}
      <Dialog
        open={Boolean(friendToRemove)}
        onOpenChange={(open) => {
          if (!open) setFriendToRemove(null)
        }}
      >
        <DialogContent className="w-[min(24rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Remove friend</DialogTitle>
            <DialogDescription>
              @{friendToRemove?.username}
            </DialogDescription>
          </DialogHeader>
          <div className="px-4 py-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            Remove{' '}
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              {friendToRemove?.displayName}
            </span>{' '}
            from your friends list? You can send a new request at any time.
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={busyKey !== null}
              onClick={() => setFriendToRemove(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busyKey !== null}
              onClick={() => void handleConfirmRemove()}
            >
              {busyKey?.startsWith('remove-') ? <Loader2 className="animate-spin" /> : <UserMinus />}
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
