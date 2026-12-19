import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Activity,
  ArrowLeftRight,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Command,
  FilePlus2,
  KeyRound,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PencilLine,
  Search,
  Settings2,
  Sun,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchSidebarCategories, getCategoryLabel } from '@/api/articlesApi'
import { formatUserRole } from '@/api/authApi'
import { fetchUnreadChatCount } from '@/api/chatApi'
import { fetchIncomingFriendRequestCount } from '@/api/friendsApi'
import {
  getStoredPresence,
  PRESENCE_CHANGE_EVENT,
  setStoredPresence,
  type UserPresenceStatus,
} from '@/api/profileApi'
import { useLiveNotifications } from '@/hooks/useLiveNotifications'
import {
  ARTICLES_CHANGED_EVENT,
  CHAT_UNREAD_CHANGED_EVENT,
  FOCUS_ARTICLE_SEARCH_EVENT,
  FRIENDS_CHANGED_EVENT,
} from '@/lib/events'
import {
  applyTheme,
  getStoredTheme,
  THEME_CHANGE_EVENT,
  type ThemeMode,
} from '@/lib/theme'
import { cn } from '@/lib/utils'

export interface UserSession {
  id: string
  displayName: string
  email: string
  role: string
  avatarUrl?: string | null
  connectionStatus: 'connected' | 'reconnecting' | 'offline'
  presence: 'online' | 'away' | 'offline'
}

export interface CategoryItem {
  id: string
  label: string
  articleCount: number
  children?: CategoryItem[]
}

export interface NotificationItem {
  id: string
  type: 'create' | 'update' | 'delete' | 'comment' | 'friend-request' | 'chat'
  message: string
  timestamp: string
  read: boolean
  relatedEntityType?: string | null
  relatedEntityId?: number | null
}

export interface AppShellProps {
  children?: ReactNode
  user?: UserSession
  categories?: CategoryItem[]
  notifications?: NotificationItem[]
  breadcrumbs?: string[]
  onCreateArticle?: () => void
  onNavigate?: (path: string) => void
  onMarkNotificationsRead?: () => void
  onLogout?: () => void
}

const notificationIcons = {
  create: FilePlus2,
  update: PencilLine,
  delete: Trash2,
  comment: MessageSquare,
  'friend-request': UserPlus,
  chat: MessageSquare,
}

function formatNotificationTimestamp(isoDate: string): string {
  const ts = new Date(isoDate).getTime()
  if (Number.isNaN(ts)) return isoDate
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function findCategoryLabel(categories: CategoryItem[], categoryId: string): string | null {
  for (const cat of categories) {
    if (cat.id === categoryId) return cat.label
    if (cat.children) {
      for (const child of cat.children) {
        if (child.id === categoryId) return child.label
      }
    }
  }
  return null
}

function deriveBreadcrumbs(
  pathname: string,
  activeCategory: string | null,
  categories: CategoryItem[],
): string[] {
  if (pathname === '/articles') {
    if (!activeCategory) return ['Knowledge Base']
    const label = findCategoryLabel(categories, activeCategory) ?? getCategoryLabel(activeCategory)
    return ['Knowledge Base', label]
  }
  if (pathname === '/articles/new') return ['Knowledge Base', 'New Article']
  if (pathname.startsWith('/articles/')) {
    const rest = pathname.slice('/articles/'.length)
    if (rest.endsWith('/edit')) {
      const id = rest.slice(0, -'/edit'.length)
      return ['Knowledge Base', `Article #${id}`, 'Edit']
    }
    return ['Knowledge Base', `Article #${rest}`]
  }
  if (pathname === '/chat') return ['Direct Chat']
  if (pathname === '/friends') return ['Friends']
  if (pathname === '/profile') return ['Profile Settings']
  if (pathname === '/import-export') return ['Import / Export']
  if (pathname === '/api-keys') return ['Public API Keys']
  if (pathname === '/health') return ['System Health']
  return ['OnBoardme']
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

function PresenceIndicator({ status }: { status: UserPresenceStatus }) {
  return (
    <span
      aria-label={`Status: ${status}`}
      title={`Status: ${status}`}
      className={cn(
        'size-2 shrink-0 rounded-full',
        status === 'Online' && 'bg-emerald-500',
        status === 'Away' && 'bg-amber-500',
        status === 'Offline' && 'bg-zinc-400',
      )}
    />
  )
}

function toPresenceStatus(raw: UserSession['presence']): UserPresenceStatus {
  if (raw === 'away') return 'Away'
  if (raw === 'offline') return 'Offline'
  return 'Online'
}

const PRESENCE_CYCLE: readonly UserPresenceStatus[] = ['Online', 'Away', 'Offline'] as const

function ConnectionIndicator({ status }: { status: UserSession['connectionStatus'] }) {
  const statusLabel = {
    connected: 'Connected to live updates',
    reconnecting: 'Reconnecting to live updates',
    offline: 'Live updates offline',
  }[status]

  return (
    <span
      aria-label={statusLabel}
      title={statusLabel}
      className={cn(
        'size-2 shrink-0 rounded-full',
        status === 'connected' && 'bg-emerald-500',
        status === 'reconnecting' && 'bg-amber-500',
        status === 'offline' && 'bg-zinc-400',
      )}
    />
  )
}

function CategoryTree({
  categories,
  isLoading,
  activeCategory,
  onSelectCategory,
}: {
  categories: CategoryItem[]
  isLoading: boolean
  activeCategory: string | null
  onSelectCategory: (categoryId: string) => void
}) {
  const [openCategories, setOpenCategories] = useState<string[]>([])

  const toggleExpanded = (categoryId: string) => {
    setOpenCategories((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId],
    )
  }

  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-2 pt-4 pb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
        Categories
      </p>
      {isLoading && categories.length === 0 ? (
        <div aria-label="Loading categories" className="space-y-1.5 px-2 py-1">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-5 w-3/4" />
        </div>
      ) : categories.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-zinc-400 dark:text-zinc-500">
          No categories yet
        </p>
      ) : (
        categories.map((category) => {
          const isOpen = openCategories.includes(category.id)
          const hasChildren = Boolean(category.children?.length)
          const isActive = activeCategory === category.id

          return (
            <div key={category.id}>
              <div
                className={cn(
                  'flex h-8 w-full items-center rounded-md transition-colors',
                  isActive
                    ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800/80 dark:text-zinc-50'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                )}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggleExpanded(category.id)}
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${category.label}`}
                    className="flex h-8 w-6 shrink-0 cursor-pointer items-center justify-center pl-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                  >
                    {isOpen ? (
                      <ChevronDown className="size-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="size-3.5 shrink-0" />
                    )}
                  </button>
                ) : (
                  <span className="flex h-8 w-6 shrink-0 items-center justify-center pl-1 text-zinc-400">
                    <ChevronRight className="size-3.5 shrink-0" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onSelectCategory(category.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 pr-2 text-left text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">{category.label}</span>
                  <span className="font-mono text-xs text-zinc-400">{category.articleCount}</span>
                </button>
              </div>
              {isOpen &&
                category.children?.map((child) => {
                  const isChildActive = activeCategory === child.id
                  return (
                    <button
                      type="button"
                      key={child.id}
                      onClick={() => onSelectCategory(child.id)}
                      aria-current={isChildActive ? 'page' : undefined}
                      className={cn(
                        'flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-md pr-2 pl-8 text-left text-[13px] transition-colors',
                        isChildActive
                          ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800/80 dark:text-zinc-50'
                          : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                      )}
                    >
                      <span className="truncate">{child.label}</span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {child.articleCount}
                      </span>
                    </button>
                  )
                })}
            </div>
          )
        })
      )}
    </div>
  )
}

function SidebarContents({
  user,
  isAdmin,
  categories,
  isLoadingCategories,
  unreadChatCount,
  pendingFriendRequestsCount,
  pathname,
  activeCategory,
  onSelectLink,
  onSelectCategory,
  onLogout,
}: {
  user: UserSession
  isAdmin: boolean
  categories: CategoryItem[]
  isLoadingCategories: boolean
  unreadChatCount: number
  pendingFriendRequestsCount: number
  pathname: string
  activeCategory: string | null
  onSelectLink: (path: string) => void
  onSelectCategory: (categoryId: string) => void
  onLogout?: () => void
}) {
  const [presence, setPresence] = useState<UserPresenceStatus>(() =>
    getStoredPresence(toPresenceStatus(user.presence)),
  )
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme)

  useEffect(() => {
    const handlePresenceSync = (event: Event) => {
      const next = (event as CustomEvent<UserPresenceStatus>).detail
      if (next === 'Online' || next === 'Away' || next === 'Offline') {
        setPresence(next)
      }
    }
    const handleThemeSync = (event: Event) => {
      const next = (event as CustomEvent<ThemeMode>).detail
      if (next === 'light' || next === 'dark') {
        setTheme(next)
      }
    }
    window.addEventListener(PRESENCE_CHANGE_EVENT, handlePresenceSync)
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeSync)
    return () => {
      window.removeEventListener(PRESENCE_CHANGE_EVENT, handlePresenceSync)
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeSync)
    }
  }, [])

  const cyclePresence = () => {
    const currentIndex = PRESENCE_CYCLE.indexOf(presence)
    const nextPresence = PRESENCE_CYCLE[(currentIndex + 1) % PRESENCE_CYCLE.length]
    setPresence(nextPresence)
    setStoredPresence(nextPresence)
  }

  const toggleTheme = () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    setTheme(nextTheme)
    applyTheme(nextTheme)
  }

  const navigationItems = useMemo(
    () => [
      { label: 'Knowledge Base', to: '/articles', icon: BookOpen },
      {
        label: 'Direct Chat',
        to: '/chat',
        icon: MessageSquare,
        count: unreadChatCount > 0 ? unreadChatCount : undefined,
        badgeTitle:
          unreadChatCount > 0
            ? `${unreadChatCount} unread ${unreadChatCount === 1 ? 'message' : 'messages'}`
            : undefined,
      },
      {
        label: 'Friends',
        to: '/friends',
        icon: Users,
        count: pendingFriendRequestsCount > 0 ? pendingFriendRequestsCount : undefined,
        badgeTitle:
          pendingFriendRequestsCount > 0
            ? `${pendingFriendRequestsCount} pending friend ${pendingFriendRequestsCount === 1 ? 'request' : 'requests'}`
            : undefined,
      },
      ...(isAdmin
        ? [{ label: 'Import / Export', to: '/import-export', icon: ArrowLeftRight }]
        : []),
      { label: 'Public API Keys', to: '/api-keys', icon: KeyRound },
      { label: 'System Health', to: '/health', icon: Activity, status: true },
    ],
    [isAdmin, pendingFriendRequestsCount, unreadChatCount],
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 px-4 dark:border-zinc-800">
        <Link
          to="/articles"
          onClick={() => onSelectLink('/articles')}
          className="flex items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <span className="flex size-6 items-center justify-center rounded-sm border border-zinc-300 dark:border-zinc-700">
            <span className="size-2.5 rotate-45 border border-zinc-700 dark:border-zinc-300" />
          </span>
          <span className="text-sm font-semibold tracking-tight">OnBoardme</span>
        </Link>
        <Badge
          variant="outline"
          className="ml-auto hidden h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal text-zinc-500 md:flex"
        >
          v1.0
        </Badge>
      </div>

      <ScrollArea className="min-h-0 flex-1 px-2 py-3">
        <nav aria-label="Primary navigation" className="flex flex-col gap-0.5">
          {navigationItems.map((item) => {
            const Icon = item.icon
            const isActive =
              item.to === '/articles'
                ? pathname === '/articles' || pathname.startsWith('/articles/')
                : pathname === item.to || pathname.startsWith(`${item.to}/`)

            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => onSelectLink(item.to)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex h-8 items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors',
                  isActive
                    ? 'bg-zinc-100 font-medium text-zinc-950 dark:bg-zinc-800/80 dark:text-zinc-50'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {'count' in item && typeof item.count === 'number' && item.count > 0 && (
                  <span
                    title={item.badgeTitle}
                    className="font-mono text-[11px] text-zinc-400"
                  >
                    {item.count > 99 ? '99+' : item.count}
                  </span>
                )}
                {'status' in item && item.status && (
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-label="Operational" />
                )}
              </Link>
            )
          })}
        </nav>
        <Separator className="my-3 bg-zinc-200 dark:bg-zinc-800" />
        <CategoryTree
          categories={categories}
          isLoading={isLoadingCategories}
          activeCategory={activeCategory}
          onSelectCategory={onSelectCategory}
        />
      </ScrollArea>

      <div className="shrink-0 border-t border-zinc-200 p-2 dark:border-zinc-800">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-md p-2 text-left hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:hover:bg-zinc-800"
              aria-label={`User menu for ${user.displayName}`}
            >
              <Avatar className="size-8 rounded-md">
                {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt={user.displayName} /> : null}
                <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  {getInitials(user.displayName)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium">{user.displayName}</span>
                  <PresenceIndicator status={presence} />
                </span>
                <span className="block truncate text-xs text-zinc-500">{user.email}</span>
              </span>
              <MoreHorizontal className="size-4 shrink-0 text-zinc-500" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            className="w-60 border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <DropdownMenuLabel className="flex items-center justify-between gap-2 text-zinc-600 dark:text-zinc-400">
              <span className="truncate">{user.displayName}</span>
              <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-mono text-[10px]">
                {formatUserRole(user.role)}
              </Badge>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => onSelectLink('/profile')}>
                <Settings2 /> Profile Settings
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault()
                  cyclePresence()
                }}
              >
                <CircleDot
                  className={cn(
                    presence === 'Online' && 'text-emerald-500',
                    presence === 'Away' && 'text-amber-500',
                    presence === 'Offline' && 'text-zinc-400',
                  )}
                />
                <span className="flex-1">Status: {presence}</span>
                <PresenceIndicator status={presence} />
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={toggleTheme}>
                {theme === 'dark' ? <Sun /> : <Moon />}
                {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onLogout?.()}>
              <LogOut /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

function NotificationCenter({
  notifications,
  onMarkNotificationsRead,
  onSelectNotification,
}: {
  notifications: NotificationItem[]
  onMarkNotificationsRead?: () => void
  onSelectNotification?: (item: NotificationItem) => void
}) {
  const [locallyReadIds, setLocallyReadIds] = useState<Set<string>>(() => new Set())
  const items = notifications.map((item) =>
    locallyReadIds.has(item.id) ? { ...item, read: true } : item,
  )
  const unreadCount = items.filter((item) => !item.read).length

  const markAllRead = () => {
    setLocallyReadIds(new Set(notifications.map((item) => item.id)))
    onMarkNotificationsRead?.()
  }

  const handleSelectItem = (item: NotificationItem) => {
    setLocallyReadIds((prev) => {
      const next = new Set(prev)
      next.add(item.id)
      return next
    })
    onSelectNotification?.(item)
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`${unreadCount} unread notifications`}
        >
          <Bell />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full border border-white bg-zinc-900 font-mono text-[9px] text-white dark:border-zinc-950 dark:bg-zinc-100 dark:text-zinc-900">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-2rem))] p-0">
        <div className="flex h-11 items-center justify-between gap-2 border-b border-zinc-200 px-3 dark:border-zinc-800">
          <span className="text-sm font-medium">Notifications</span>
          <Button variant="ghost" size="xs" onClick={markAllRead} disabled={unreadCount === 0}>
            <Check /> Mark all as read
          </Button>
        </div>
        <ScrollArea className="max-h-80">
          {items.length > 0 ? (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((item) => {
                const Icon = notificationIcons[item.type]
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectItem(item)}
                    className="flex w-full cursor-pointer gap-2.5 px-3 py-3 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                  >
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 dark:border-zinc-800">
                      <Icon className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs leading-5 text-zinc-700 dark:text-zinc-300">
                        {item.message}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-zinc-400">{item.timestamp}</p>
                    </div>
                    {!item.read && (
                      <span
                        className="mt-1.5 size-1.5 shrink-0 rounded-full bg-zinc-900 dark:bg-zinc-100"
                        aria-label="Unread"
                      />
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="px-4 py-10 text-center text-sm text-zinc-500">
              No new notifications
            </div>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}

const DEFAULT_USER: UserSession = {
  id: '0',
  displayName: 'User',
  email: '',
  role: 'Member',
  connectionStatus: 'offline',
  presence: 'offline',
}

export function AppShell({
  children,
  user = DEFAULT_USER,
  categories: providedCategories,
  notifications: providedNotifications,
  breadcrumbs,
  onCreateArticle,
  onNavigate,
  onMarkNotificationsRead,
  onLogout,
}: AppShellProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const liveNotifications = useLiveNotifications(!providedNotifications)

  const [liveCategoriesState, setLiveCategoriesState] = useState<{
    loadedForUser: string | null
    items: CategoryItem[]
  }>({
    loadedForUser: null,
    items: [],
  })
  const [unreadChatCount, setUnreadChatCount] = useState(0)
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState(0)

  // Live sidebar categories & article counts from the backend API
  useEffect(() => {
    if (providedCategories) return

    const controller = new AbortController()
    const loadCategories = () => {
      void fetchSidebarCategories(controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            setLiveCategoriesState({ loadedForUser: user.id, items })
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLiveCategoriesState({ loadedForUser: user.id, items: [] })
          }
        })
    }

    loadCategories()
    window.addEventListener(ARTICLES_CHANGED_EVENT, loadCategories)
    return () => {
      controller.abort()
      window.removeEventListener(ARTICLES_CHANGED_EVENT, loadCategories)
    }
  }, [providedCategories, user.id])

  // Live Direct Chat unread count & Friends incoming pending request count
  useEffect(() => {
    const controller = new AbortController()

    const loadChatCount = () => {
      void fetchUnreadChatCount(controller.signal)
        .then((count) => {
          if (!controller.signal.aborted) setUnreadChatCount(count)
        })
        .catch(() => undefined)
    }

    const loadFriendRequestsCount = () => {
      void fetchIncomingFriendRequestCount(controller.signal)
        .then((count) => {
          if (!controller.signal.aborted) setPendingFriendRequestsCount(count)
        })
        .catch(() => undefined)
    }

    loadChatCount()
    loadFriendRequestsCount()

    window.addEventListener(CHAT_UNREAD_CHANGED_EVENT, loadChatCount)
    window.addEventListener(FRIENDS_CHANGED_EVENT, loadFriendRequestsCount)
    return () => {
      controller.abort()
      window.removeEventListener(CHAT_UNREAD_CHANGED_EVENT, loadChatCount)
      window.removeEventListener(FRIENDS_CHANGED_EVENT, loadFriendRequestsCount)
    }
  }, [user.id])

  const resolvedCategories = providedCategories ?? liveCategoriesState.items
  const isLoadingCategories =
    !providedCategories && liveCategoriesState.loadedForUser !== user.id

  const resolvedNotifications = useMemo<NotificationItem[]>(() => {
    if (providedNotifications) return providedNotifications
    return liveNotifications.notifications.map((item) => ({
      id: item.id,
      type: item.type,
      message: item.message,
      timestamp: formatNotificationTimestamp(item.createdAtUtc),
      read: item.read,
      relatedEntityType: item.relatedEntityType,
      relatedEntityId: item.relatedEntityId,
    }))
  }, [liveNotifications.notifications, providedNotifications])

  const effectiveUser = useMemo<UserSession>(() => {
    if (providedNotifications) return user
    return {
      ...user,
      connectionStatus: liveNotifications.connectionStatus,
    }
  }, [liveNotifications.connectionStatus, providedNotifications, user])

  const isAdmin = formatUserRole(effectiveUser.role) === 'Admin'

  const handleMarkNotificationsRead = () => {
    if (onMarkNotificationsRead) {
      onMarkNotificationsRead()
    } else {
      void liveNotifications.markAllRead().catch(() => undefined)
    }
  }

  const handleSelectNotification = (item: NotificationItem) => {
    if (!providedNotifications) {
      void liveNotifications.markOneRead(item.id).catch(() => undefined)
    }
    if (item.relatedEntityType === 'Article' && item.relatedEntityId) {
      navigate(`/articles/${item.relatedEntityId}`)
    } else if (item.relatedEntityType === 'Friendship') {
      navigate('/friends')
    } else if (item.relatedEntityType === 'Chat') {
      navigate(
        item.relatedEntityId ? `/chat?userId=${item.relatedEntityId}` : '/chat',
      )
    }
  }

  const activeCategory =
    location.pathname === '/articles' ? searchParams.get('category') : null

  const resolvedBreadcrumbs = useMemo(
    () => breadcrumbs ?? deriveBreadcrumbs(location.pathname, activeCategory, resolvedCategories),
    [breadcrumbs, location.pathname, activeCategory, resolvedCategories],
  )

  const handleFocusSearch = useCallback(() => {
    setMobileNavOpen(false)
    if (location.pathname === '/articles') {
      window.dispatchEvent(new CustomEvent(FOCUS_ARTICLE_SEARCH_EVENT))
    } else {
      navigate('/articles', { state: { focusSearch: Date.now() } })
    }
  }, [location.pathname, navigate])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        handleFocusSearch()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleFocusSearch])

  const handleSelectLink = (path: string) => {
    setMobileNavOpen(false)
    if (onNavigate) {
      onNavigate(path)
    } else if (path === '/profile') {
      navigate('/profile')
    }
  }

  const handleSelectCategory = (categoryId: string) => {
    const target = `/articles?category=${encodeURIComponent(categoryId)}`
    setMobileNavOpen(false)
    if (onNavigate) {
      onNavigate(target)
    } else {
      navigate(target)
    }
  }

  const handleCreateArticle = () => {
    if (!isAdmin) return
    if (onCreateArticle) {
      onCreateArticle()
    } else {
      navigate('/articles/new')
    }
  }

  const sidebarProps = {
    user: effectiveUser,
    isAdmin,
    categories: resolvedCategories,
    isLoadingCategories,
    unreadChatCount,
    pendingFriendRequestsCount,
    pathname: location.pathname,
    activeCategory,
    onSelectLink: handleSelectLink,
    onSelectCategory: handleSelectCategory,
    onLogout,
  }

  return (
    <div className="flex h-dvh min-h-[480px] overflow-hidden bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200 md:block dark:border-zinc-800">
        <SidebarContents {...sidebarProps} />
      </aside>

      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Main navigation"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/30"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative h-full w-60 max-w-[85vw] border-r border-zinc-200 dark:border-zinc-800">
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-2 right-2 z-10"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
            >
              <X />
            </Button>
            <SidebarContents {...sidebarProps} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-10 flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-3 md:px-4 dark:border-zinc-800 dark:bg-zinc-950">
          <Button
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </Button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-xs sm:text-sm"
          >
            {resolvedBreadcrumbs.map((crumb, index) => (
              <span key={`${crumb}-${index}`} className="flex min-w-0 items-center gap-1.5">
                {index > 0 && <span className="text-zinc-400">/</span>}
                <span
                  className={cn(
                    'truncate',
                    index === resolvedBreadcrumbs.length - 1
                      ? 'font-medium text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-500',
                  )}
                >
                  {crumb}
                </span>
              </span>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={handleFocusSearch}
              className="hidden w-56 justify-start gap-2 bg-zinc-100/70 text-zinc-500 sm:flex lg:w-64 dark:bg-zinc-900"
            >
              <Search className="size-3.5" />
              <span className="flex-1 text-left text-xs">Search articles, tags...</span>
              <span className="flex items-center gap-0.5 rounded border border-zinc-300 px-1 font-mono text-[10px] leading-4 text-zinc-500 dark:border-zinc-700">
                <Command className="size-2.5" /> K
              </span>
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              className="sm:hidden"
              onClick={handleFocusSearch}
              aria-label="Search"
            >
              <Search />
            </Button>
            {isAdmin && (
              <Button size="sm" className="gap-1.5" onClick={handleCreateArticle}>
                <FilePlus2 />
                <span className="hidden sm:inline">New Article</span>
              </Button>
            )}
            <NotificationCenter
              notifications={resolvedNotifications}
              onMarkNotificationsRead={handleMarkNotificationsRead}
              onSelectNotification={handleSelectNotification}
            />
          </div>
        </header>

        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="flex-1 p-4 sm:p-6">{children ?? <Outlet />}</div>
          <footer className="flex min-h-10 shrink-0 items-center gap-4 border-t border-zinc-200 px-4 text-xs text-zinc-500 sm:px-6 dark:border-zinc-800">
            <Link to="/privacy" className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Privacy Policy
            </Link>
            <Link to="/terms" className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Terms of Service
            </Link>
            <span className="ml-auto hidden items-center gap-1.5 font-mono text-[10px] sm:flex">
              <ConnectionIndicator status={effectiveUser.connectionStatus} />
              {effectiveUser.connectionStatus === 'connected'
                ? 'LIVE'
                : effectiveUser.connectionStatus.toUpperCase()}
            </span>
          </footer>
        </main>
      </div>
    </div>
  )
}
