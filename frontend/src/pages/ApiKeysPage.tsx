import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import {
  createApiKey,
  fetchApiKeys,
  revokeApiKey,
  type ApiKeyDto,
} from '@/api/apiKeysApi'
import { ApiError } from '@/api/authApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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

const RATE_LIMIT_OPTIONS = [30, 60, 120] as const

function formatDate(isoDate: string | null): string {
  if (!isoDate) return 'Never'
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatRelative(isoDate: string | null): string {
  if (!isoDate) return 'Never'
  const ts = new Date(isoDate).getTime()
  if (Number.isNaN(ts)) return isoDate
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function ApiKeysPage() {
  const [refreshNonce, setRefreshNonce] = useState(0)
  const fetchKey = String(refreshNonce)

  const [keysState, setKeysState] = useState<{
    key: string
    items: ApiKeyDto[]
    error: string | null
  }>({
    key: '',
    items: [],
    error: null,
  })

  // Create key dialog state
  const [createOpen, setCreateOpen] = useState(false)
  const [keyName, setKeyName] = useState('')
  const [rateLimit, setRateLimit] = useState<number>(60)
  const [nameError, setNameError] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createdSecret, setCreatedSecret] = useState<{
    name: string
    plainTextKey: string
  } | null>(null)
  const [copiedSecret, setCopiedSecret] = useState(false)

  // Revoke dialog state
  const [keyToRevoke, setKeyToRevoke] = useState<ApiKeyDto | null>(null)
  const [isRevoking, setIsRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchApiKeys(controller.signal)
      .then((items) => setKeysState({ key: fetchKey, items, error: null }))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message = err instanceof ApiError ? err.message : 'Unable to load API keys.'
        setKeysState({ key: fetchKey, items: [], error: message })
      })
    return () => controller.abort()
  }, [fetchKey])

  const isLoading = keysState.key !== fetchKey
  const keys = keysState.items
  const loadError = keysState.key === fetchKey ? keysState.error : null
  const activeCount = keys.filter((k) => k.isActive).length

  const openCreateDialog = () => {
    setKeyName('')
    setRateLimit(60)
    setNameError(null)
    setCreateError(null)
    setCreatedSecret(null)
    setCopiedSecret(false)
    setCreateOpen(true)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = keyName.trim()
    if (trimmed.length < 3) {
      setNameError('Key name must be at least 3 characters.')
      return
    }
    if (trimmed.length > 100) {
      setNameError('Key name must be 100 characters or fewer.')
      return
    }

    setNameError(null)
    setCreateError(null)
    setIsCreating(true)
    try {
      const response = await createApiKey({
        name: trimmed,
        rateLimitPerMinute: rateLimit,
      })
      setCreatedSecret({
        name: response.apiKey.name,
        plainTextKey: response.plainTextKey,
      })
      setRefreshNonce((n) => n + 1)
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Failed to generate API key.')
    } finally {
      setIsCreating(false)
    }
  }

  const handleCopySecret = async () => {
    if (!createdSecret) return
    try {
      await navigator.clipboard.writeText(createdSecret.plainTextKey)
      setCopiedSecret(true)
      window.setTimeout(() => setCopiedSecret(false), 1800)
    } catch {
      // Ignore clipboard failures
    }
  }

  const handleConfirmRevoke = async () => {
    if (!keyToRevoke) return
    setRevokeError(null)
    setIsRevoking(true)
    try {
      await revokeApiKey(keyToRevoke.id)
      setKeyToRevoke(null)
      setRefreshNonce((n) => n + 1)
    } catch (err) {
      setRevokeError(err instanceof ApiError ? err.message : 'Failed to revoke API key.')
      setKeyToRevoke(null)
    } finally {
      setIsRevoking(false)
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Public API Keys
            </h1>
            <Badge variant="secondary" className="h-5 rounded-sm px-1.5 font-mono text-xs font-normal">
              {activeCount} active
            </Badge>
          </div>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Manage scoped keys for programmatic access to the OnBoardme REST API.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href="/swagger" target="_blank" rel="noreferrer noopener">
              <ExternalLink />
              <span>OpenAPI / Swagger</span>
            </a>
          </Button>
          <Button size="sm" onClick={openCreateDialog}>
            <Plus />
            <span>Generate New Key</span>
          </Button>
        </div>
      </div>

      {/* Rate-Limit Quota & Usage Reference Strip */}
      <div className="grid gap-3 rounded-md border border-zinc-200 bg-zinc-50/70 p-3.5 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Auth Header
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            X-API-Key: your-key
          </p>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Default Quota
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            60 req/min · Fixed window
          </p>
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Public Endpoints
          </p>
          <p className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
            /api/public/v1/articles · /categories · /tags
          </p>
        </div>
      </div>

      {revokeError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{revokeError}</AlertDescription>
        </Alert>
      )}

      {loadError && (
        <Alert variant="destructive" className="items-center justify-between">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <AlertTitle>Unable to load API keys</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setRefreshNonce((n) => n + 1)}>
            <RotateCcw />
            Retry
          </Button>
        </Alert>
      )}

      {/* Keys Table */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Key Reference</th>
                <th className="px-4 py-2.5 font-medium">Quota</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium">Last Used</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-36" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-32" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-16" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-5 w-16" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
                    <td className="px-4 py-3"><Skeleton className="h-4 w-16" /></td>
                    <td className="px-4 py-3 text-right"><Skeleton className="ml-auto h-6 w-16" /></td>
                  </tr>
                ))
              ) : keys.length > 0 ? (
                keys.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40"
                  >
                    <td className="px-4 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                      {item.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                      {item.keyPrefix}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                      {item.rateLimitPerMinute}/min
                    </td>
                    <td className="px-4 py-3">
                      {item.isActive ? (
                        <Badge
                          variant="outline"
                          className="h-5 gap-1.5 rounded-sm px-1.5 font-mono text-[11px] font-normal"
                        >
                          <span className="size-1.5 rounded-full bg-emerald-500" />
                          Active
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="h-5 rounded-sm px-1.5 font-mono text-[11px] font-normal text-zinc-500"
                        >
                          Revoked
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                      {formatDate(item.createdAtUtc)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-500">
                      {formatRelative(item.lastUsedAtUtc)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.isActive ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setKeyToRevoke(item)}
                          className="text-zinc-500 hover:text-destructive"
                        >
                          <Trash2 />
                          Revoke
                        </Button>
                      ) : (
                        <span className="font-mono text-[11px] text-zinc-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <KeyRound className="mx-auto size-5 text-zinc-400" />
                    <p className="mt-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      No API keys issued
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Generate a key to integrate external scripts or CI pipelines.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Generate New Key Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[min(28rem,calc(100vw-2rem))]">
          {createdSecret ? (
            <>
              <DialogHeader>
                <DialogTitle>API key generated</DialogTitle>
                <DialogDescription>{createdSecret.name} · SHOWN ONCE</DialogDescription>
              </DialogHeader>

              <div className="space-y-3 px-4 py-4">
                <Alert>
                  <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <AlertDescription>
                    Copy and store this secret key now. Only its cryptographic hash is saved on the
                    server—it cannot be viewed again after closing this dialog.
                  </AlertDescription>
                </Alert>

                <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                  <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs text-zinc-900 dark:text-zinc-100">
                    {createdSecret.plainTextKey}
                  </code>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void handleCopySecret()}
                    className="shrink-0"
                  >
                    {copiedSecret ? (
                      <>
                        <Check className="text-emerald-600 dark:text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button size="sm" onClick={() => setCreateOpen(false)}>
                  Done
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={handleCreateSubmit} noValidate>
              <DialogHeader>
                <DialogTitle>Generate new API key</DialogTitle>
                <DialogDescription>POST /api/api-keys · SHA-256 hashed at rest</DialogDescription>
              </DialogHeader>

              <div className="space-y-4 px-4 py-4">
                {createError && (
                  <Alert variant="destructive">
                    <AlertCircle />
                    <AlertDescription>{createError}</AlertDescription>
                  </Alert>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="api-key-name">Key name</Label>
                  <Input
                    id="api-key-name"
                    value={keyName}
                    maxLength={100}
                    disabled={isCreating}
                    placeholder="e.g., GitHub Actions Docs Sync"
                    onChange={(e) => {
                      setKeyName(e.target.value)
                      if (nameError) setNameError(null)
                    }}
                    aria-invalid={Boolean(nameError)}
                  />
                  {nameError && (
                    <p className="font-mono text-xs text-destructive">{nameError}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="api-key-rate-limit">Rate limit quota</Label>
                  <NativeSelect
                    id="api-key-rate-limit"
                    value={String(rateLimit)}
                    disabled={isCreating}
                    onChange={(e) => setRateLimit(Number(e.target.value))}
                    className="w-full"
                  >
                    {RATE_LIMIT_OPTIONS.map((limit) => (
                      <option key={limit} value={limit}>
                        {limit} requests / minute
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isCreating}
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isCreating}>
                  {isCreating ? <Loader2 className="animate-spin" /> : <KeyRound />}
                  <span>{isCreating ? 'Generating...' : 'Generate Key'}</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke Confirmation Dialog */}
      <Dialog
        open={Boolean(keyToRevoke)}
        onOpenChange={(open) => {
          if (!open) setKeyToRevoke(null)
        }}
      >
        <DialogContent className="w-[min(24rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Revoke API key</DialogTitle>
            <DialogDescription>{keyToRevoke?.keyPrefix}</DialogDescription>
          </DialogHeader>
          <div className="px-4 py-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            Revoke{' '}
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              {keyToRevoke?.name}
            </span>
            ? Any integrations using this key will immediately receive HTTP 401 responses.
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={isRevoking}
              onClick={() => setKeyToRevoke(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={isRevoking}
              onClick={() => void handleConfirmRevoke()}
            >
              {isRevoking ? <Loader2 className="animate-spin" /> : <Trash2 />}
              Revoke Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
