import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  CheckCheck,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  RotateCcw,
  Search,
  Send,
  WifiOff,
  X,
} from 'lucide-react'
import { ApiError } from '@/api/authApi'
import {
  fetchConversations,
  fetchMessages,
  markConversationRead,
  sendMessage,
  type ChatMessageDto,
  type ConversationSummaryDto,
} from '@/api/chatApi'
import { fetchFriends, type FriendUserDto } from '@/api/friendsApi'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/useAuth'
import {
  useChatAndPresenceHub,
  type HubConnectionStatus,
} from '@/hooks/useChatAndPresenceHub'
import { cn } from '@/lib/utils'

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

function formatMessageTime(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatCompactTime(isoDate: string): string {
  const ts = new Date(isoDate).getTime()
  if (Number.isNaN(ts)) return ''
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

function SignalRStatusPill({ status }: { status: HubConnectionStatus }) {
  const meta = {
    Connected: { label: 'Live', dotClass: 'bg-emerald-500' },
    Reconnecting: { label: 'Reconnecting', dotClass: 'bg-amber-500' },
    Disconnected: { label: 'Offline', dotClass: 'bg-zinc-400' },
  }[status]

  return (
    <span
      title={`SignalR status: ${status}`}
      className="inline-flex items-center gap-1.5 rounded-sm border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
    >
      <span className={cn('size-1.5 rounded-full', meta.dotClass)} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  )
}

export function DirectChatPage() {
  const { user } = useAuth()
  const currentUserId = user?.id ?? 1
  const [searchParams, setSearchParams] = useSearchParams()

  const rawPeerParam = searchParams.get('userId')
  const urlPeerId =
    rawPeerParam && /^\d+$/.test(rawPeerParam)
      ? Number.parseInt(rawPeerParam, 10)
      : null

  const [convSearch, setConvSearch] = useState('')
  const [retryNonce, setRetryNonce] = useState(0)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(urlPeerId))

  const [draft, setDraft] = useState('')
  const [sendError, setSendError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Fetch conversations + friends list
  const convKey = `${currentUserId}:${retryNonce}`
  const [convState, setConvState] = useState<{
    key: string
    conversations: ConversationSummaryDto[]
    friends: FriendUserDto[]
    error: string | null
  }>({
    key: '',
    conversations: [],
    friends: [],
    error: null,
  })

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchConversations(currentUserId, controller.signal),
      fetchFriends(controller.signal),
    ])
      .then(([conversations, friends]) => {
        setConvState({ key: convKey, conversations, friends, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Unable to load conversations.'
        setConvState({ key: convKey, conversations: [], friends: [], error: message })
      })

    return () => controller.abort()
  }, [convKey, currentUserId])

  const isLoadingConvs = convState.key !== convKey
  const conversations = convState.conversations
  const friends = convState.friends
  const convError = convState.key === convKey ? convState.error : null

  const activePeerId = useMemo(() => {
    if (urlPeerId !== null) return urlPeerId
    return conversations[0]?.peer.id ?? null
  }, [conversations, urlPeerId])

  const activePeer = useMemo<FriendUserDto | null>(() => {
    if (activePeerId === null) return null
    const fromConv = conversations.find((c) => c.peer.id === activePeerId)?.peer
    if (fromConv) return fromConv
    const fromFriends = friends.find((f) => f.id === activePeerId)
    if (fromFriends) return fromFriends
    return null
  }, [activePeerId, conversations, friends])

  // Fetch active thread messages
  const msgKey = activePeerId !== null ? `${activePeerId}:${retryNonce}` : 'none'
  const [msgState, setMsgState] = useState<{
    key: string
    items: ChatMessageDto[]
    error: string | null
  }>({
    key: 'none',
    items: [],
    error: null,
  })

  useEffect(() => {
    if (activePeerId === null) return
    const controller = new AbortController()
    fetchMessages(activePeerId, controller.signal)
      .then((items) => {
        setMsgState({ key: msgKey, items, error: null })
        void markConversationRead(activePeerId, currentUserId)
        setConvState((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.peer.id === activePeerId ? { ...c, unreadCount: 0 } : c,
          ),
        }))
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Failed to load messages.'
        setMsgState({ key: msgKey, items: [], error: message })
      })

    return () => controller.abort()
  }, [activePeerId, currentUserId, msgKey])

  const isLoadingMessages = activePeerId !== null && msgState.key !== msgKey
  const messages = msgState.key === msgKey ? msgState.items : []
  const messagesError = msgState.key === msgKey ? msgState.error : null

  // Auto-scroll to bottom on thread/message changes
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activePeerId, messages.length])

  // Real-time SignalR message & presence integration
  const initialOnlineIds = useMemo(() => {
    const ids = new Set<number>()
    for (const c of conversations) {
      if (c.peer.isOnline) ids.add(c.peer.id)
    }
    for (const f of friends) {
      if (f.isOnline) ids.add(f.id)
    }
    return Array.from(ids)
  }, [conversations, friends])

  const handleIncomingMessage = useCallback(
    (incoming: ChatMessageDto) => {
      const peerId =
        incoming.senderId === currentUserId ? incoming.receiverId : incoming.senderId

      // Append to active message list with duplicate prevention
      if (peerId === activePeerId) {
        setMsgState((prev) => {
          if (prev.key !== msgKey) return prev
          if (prev.items.some((m) => m.id === incoming.id)) return prev
          return { ...prev, items: [...prev.items, incoming] }
        })
        if (incoming.senderId === activePeerId) {
          void markConversationRead(activePeerId, currentUserId)
        }
      }

      // Update conversation list summary
      setConvState((prev) => {
        const exists = prev.conversations.some((c) => c.peer.id === peerId)
        if (!exists) {
          const peer = prev.friends.find((f) => f.id === peerId)
          if (!peer) return prev
          const created: ConversationSummaryDto = {
            peer,
            lastMessage: incoming,
            unreadCount: peerId === activePeerId || incoming.senderId === currentUserId ? 0 : 1,
          }
          return { ...prev, conversations: [created, ...prev.conversations] }
        }
        const updated = prev.conversations.map((c) => {
          if (c.peer.id !== peerId) return c
          const incrementUnread =
            peerId !== activePeerId && incoming.senderId !== currentUserId ? 1 : 0
          return {
            ...c,
            lastMessage: incoming,
            unreadCount: c.unreadCount + incrementUnread,
          }
        })
        updated.sort((a, b) => {
          const aTime = a.lastMessage ? new Date(a.lastMessage.createdAtUtc).getTime() : 0
          const bTime = b.lastMessage ? new Date(b.lastMessage.createdAtUtc).getTime() : 0
          return bTime - aTime
        })
        return { ...prev, conversations: updated }
      })
    },
    [activePeerId, currentUserId, msgKey],
  )

  const handleMessagesRead = useCallback(
    (readerPeerId: number) => {
      if (readerPeerId !== activePeerId) return
      setMsgState((prev) => {
        if (prev.key !== msgKey) return prev
        return {
          ...prev,
          items: prev.items.map((m) =>
            m.senderId === currentUserId ? { ...m, isRead: true } : m,
          ),
        }
      })
    },
    [activePeerId, currentUserId, msgKey],
  )

  const { connectionStatus, onlineUserIds } = useChatAndPresenceHub({
    initialOnlineUserIds: initialOnlineIds,
    onMessageReceived: handleIncomingMessage,
    onMessagesRead: handleMessagesRead,
    onReconnected: () => setRetryNonce((value) => value + 1),
  })

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(
      (c) =>
        c.peer.displayName.toLowerCase().includes(q) ||
        c.peer.username.toLowerCase().includes(q) ||
        (c.lastMessage?.content.toLowerCase().includes(q) ?? false),
    )
  }, [convSearch, conversations])

  const selectConversation = (peer: FriendUserDto) => {
    setConvState((prev) => {
      if (prev.conversations.some((c) => c.peer.id === peer.id)) return prev
      return {
        ...prev,
        conversations: [{ peer, lastMessage: null, unreadCount: 0 }, ...prev.conversations],
      }
    })
    setSearchParams({ userId: String(peer.id) }, { replace: true })
    setMobileShowThread(true)
    setNewChatOpen(false)
    setSendError(null)
  }

  const submitMessage = async () => {
    if (activePeerId === null) return
    const trimmed = draft.trim()
    if (!trimmed) return

    setSendError(null)
    setIsSending(true)
    try {
      const sent = await sendMessage(activePeerId, trimmed, currentUserId)
      setDraft('')
      handleIncomingMessage(sent)
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : 'Failed to send message.')
    } finally {
      setIsSending(false)
    }
  }

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitMessage()
  }

  const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!isSending && draft.trim()) {
        void submitMessage()
      }
    }
  }

  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0)
  const isActivePeerOnline = activePeer ? onlineUserIds.has(activePeer.id) : false

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col">
      <div className="flex h-[calc(100dvh-8.5rem)] min-h-[480px] overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        {/* Left Pane: Conversation List */}
        <aside
          aria-label="Conversations"
          className={cn(
            'flex w-full shrink-0 flex-col border-r border-zinc-200 md:w-72 dark:border-zinc-800',
            mobileShowThread ? 'hidden md:flex' : 'flex',
          )}
        >
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Messages
              </h1>
              {totalUnread > 0 && (
                <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-mono text-[11px]">
                  {totalUnread}
                </Badge>
              )}
            </div>

            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => setNewChatOpen(true)}
              aria-label="Start new chat"
              title="Start new chat"
            >
              <MessageSquarePlus className="size-3.5" />
            </Button>
          </div>

          <div className="shrink-0 border-b border-zinc-200 p-2 dark:border-zinc-800">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-400"
              />
              <Input
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Search conversations..."
                aria-label="Search conversations"
                className="h-7 pr-7 pl-8 text-xs"
              />
              {convSearch && (
                <button
                  type="button"
                  onClick={() => setConvSearch('')}
                  aria-label="Clear conversation search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            {convError && (
              <div className="p-2.5">
                <Alert variant="destructive" className="flex-col items-start gap-2 p-2.5">
                  <AlertDescription>{convError}</AlertDescription>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => setRetryNonce((n) => n + 1)}
                  >
                    <RotateCcw />
                    Retry
                  </Button>
                </Alert>
              </div>
            )}

            {isLoadingConvs ? (
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-2.5 px-3 py-3">
                    <Skeleton className="size-8 rounded-md" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-24" />
                      <Skeleton className="h-3 w-36" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredConversations.length > 0 ? (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {filteredConversations.map((conv) => {
                  const isActive = conv.peer.id === activePeerId
                  const isOnline = onlineUserIds.has(conv.peer.id)
                  return (
                    <li key={conv.peer.id}>
                      <button
                        type="button"
                        onClick={() => selectConversation(conv.peer)}
                        className={cn(
                          'flex w-full cursor-pointer items-start gap-2.5 px-3 py-2.5 text-left transition-colors',
                          isActive
                            ? 'bg-zinc-100 dark:bg-zinc-800/80'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50',
                        )}
                      >
                        <div className="relative mt-0.5 shrink-0">
                          <Avatar className="size-8 rounded-md">
                            {conv.peer.avatarUrl ? (
                              <AvatarImage src={conv.peer.avatarUrl} alt={conv.peer.displayName} />
                            ) : null}
                            <AvatarFallback className="rounded-md bg-zinc-200 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                              {getInitials(conv.peer.displayName)}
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

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {conv.peer.displayName}
                            </span>
                            {conv.lastMessage && (
                              <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                                {formatCompactTime(conv.lastMessage.createdAtUtc)}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="line-clamp-1 text-xs text-zinc-500 dark:text-zinc-400">
                              {conv.lastMessage
                                ? conv.lastMessage.content
                                : 'Start a conversation...'}
                            </p>
                            {conv.unreadCount > 0 && (
                              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-sm bg-zinc-900 px-1 font-mono text-[10px] text-white dark:bg-zinc-100 dark:text-zinc-950">
                                {conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="px-4 py-10 text-center">
                <p className="text-xs text-zinc-500">No conversations found.</p>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setNewChatOpen(true)}
                  className="mt-3"
                >
                  <MessageSquarePlus />
                  Start a chat
                </Button>
              </div>
            )}
          </ScrollArea>
        </aside>

        {/* Right Pane: Active Thread */}
        <div
          className={cn(
            'min-w-0 flex-1 flex-col',
            mobileShowThread ? 'flex' : 'hidden md:flex',
          )}
        >
          {activePeer ? (
            <>
              {/* Active Conversation Header */}
              <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-3.5 dark:border-zinc-800">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Back to conversations"
                    className="md:hidden"
                  >
                    <ArrowLeft />
                  </Button>

                  <div className="relative shrink-0">
                    <Avatar className="size-7 rounded-sm">
                      {activePeer.avatarUrl ? (
                        <AvatarImage src={activePeer.avatarUrl} alt={activePeer.displayName} />
                      ) : null}
                      <AvatarFallback className="rounded-sm bg-zinc-200 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                        {getInitials(activePeer.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      className={cn(
                        'absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-white dark:border-zinc-950',
                        isActivePeerOnline ? 'bg-emerald-500' : 'bg-zinc-400',
                      )}
                    />
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {activePeer.displayName}
                    </p>
                    <p className="truncate font-mono text-[11px] text-zinc-500">
                      @{activePeer.username} · {isActivePeerOnline ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </div>

                <SignalRStatusPill status={connectionStatus} />
              </div>

              {/* Reconnecting Amber Banner */}
              {connectionStatus !== 'Connected' && (
                <div
                  role="status"
                  className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3.5 py-1.5 font-mono text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  <WifiOff className="size-3.5 shrink-0" />
                  <span>Reconnecting to real-time server...</span>
                </div>
              )}

              {/* Message History */}
              <ScrollArea className="min-h-0 flex-1 px-4 py-4">
                {messagesError && (
                  <Alert variant="destructive" className="mb-3 items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="size-4 shrink-0" />
                      <AlertDescription>{messagesError}</AlertDescription>
                    </div>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => setRetryNonce((n) => n + 1)}
                    >
                      <RotateCcw />
                      Retry
                    </Button>
                  </Alert>
                )}

                {isLoadingMessages ? (
                  <div className="space-y-4">
                    <div className="flex justify-start">
                      <Skeleton className="h-12 w-64 rounded-md" />
                    </div>
                    <div className="flex justify-end">
                      <Skeleton className="h-12 w-56 rounded-md" />
                    </div>
                    <div className="flex justify-start">
                      <Skeleton className="h-16 w-72 rounded-md" />
                    </div>
                  </div>
                ) : messages.length > 0 ? (
                  <div className="space-y-3">
                    {messages.map((msg) => {
                      const isOutgoing = msg.senderId === currentUserId
                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            'flex flex-col',
                            isOutgoing ? 'items-end' : 'items-start',
                          )}
                        >
                          <div
                            className={cn(
                              'max-w-[80%] rounded-md border px-3 py-2 text-sm leading-5 whitespace-pre-wrap sm:max-w-[70%]',
                              isOutgoing
                                ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                                : 'border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100',
                            )}
                          >
                            {msg.content}
                          </div>
                          <div className="mt-1 flex items-center gap-1 font-mono text-[10px] text-zinc-400">
                            <time
                              dateTime={msg.createdAtUtc}
                              title={new Date(msg.createdAtUtc).toLocaleString()}
                            >
                              {formatMessageTime(msg.createdAtUtc)}
                            </time>
                            {isOutgoing && msg.isRead && (
                              <CheckCheck className="size-3 text-emerald-600 dark:text-emerald-400" />
                            )}
                          </div>
                        </div>
                      )
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center py-16 text-center">
                    <span className="flex size-9 items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                      <MessageSquare className="size-4" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      Start a conversation with {activePeer.displayName}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Send a direct message below. Press Enter to send.
                    </p>
                  </div>
                )}
              </ScrollArea>

              {/* Message Composer */}
              <form
                onSubmit={handleFormSubmit}
                className="shrink-0 border-t border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40"
              >
                {sendError && (
                  <p role="alert" className="mb-2 font-mono text-xs text-destructive">
                    {sendError}
                  </p>
                )}

                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleInputKeyDown}
                    disabled={isSending}
                    rows={1}
                    placeholder={`Message ${activePeer.displayName}...`}
                    aria-label={`Message ${activePeer.displayName}`}
                    className="max-h-28 min-h-9 flex-1 resize-none rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus-visible:border-zinc-400 focus-visible:ring-2 focus-visible:ring-zinc-200 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus-visible:border-zinc-600 dark:focus-visible:ring-zinc-800"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSending || !draft.trim()}
                    className="h-9 shrink-0 px-3"
                  >
                    {isSending ? <Loader2 className="animate-spin" /> : <Send />}
                    <span>Send</span>
                  </Button>
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-zinc-400">
                  Enter to send · Shift + Enter for new line
                </p>
              </form>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <MessageSquare className="size-6 text-zinc-400" />
              <p className="mt-2.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Select a conversation
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Choose a teammate on the left or start a new direct chat.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNewChatOpen(true)}
                className="mt-4"
              >
                <MessageSquarePlus />
                New chat
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Start New Chat Dialog */}
      <Dialog open={newChatOpen} onOpenChange={setNewChatOpen}>
        <DialogContent className="w-[min(24rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Start a direct chat</DialogTitle>
            <DialogDescription>Select a friend to open a conversation</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto">
            {friends.length > 0 ? (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {friends.map((friend) => {
                  const isOnline = onlineUserIds.has(friend.id)
                  return (
                    <li key={friend.id}>
                      <button
                        type="button"
                        onClick={() => selectConversation(friend)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar size="sm" className="rounded-sm">
                            <AvatarFallback className="rounded-sm bg-zinc-200 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                              {getInitials(friend.displayName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {friend.displayName}
                            </p>
                            <p className="font-mono text-xs text-zinc-500">@{friend.username}</p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'size-2 shrink-0 rounded-full',
                            isOnline ? 'bg-emerald-500' : 'bg-zinc-400',
                          )}
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="px-4 py-8 text-center text-xs text-zinc-500">
                Add friends first to start a direct chat.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
