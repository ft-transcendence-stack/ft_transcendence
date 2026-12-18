import { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Eye,
  File,
  FileCode,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  Trash2,
} from 'lucide-react'
import { fetchAttachmentPreview, formatFileSize, type ArticleAttachmentDto } from '@/api/articlesApi'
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

interface ArticleAttachmentsStripProps {
  attachments: ArticleAttachmentDto[]
  canDelete?: boolean
  onDownload: (attachment: ArticleAttachmentDto) => Promise<void>
  onDelete?: (attachmentId: number) => Promise<void>
}

type PreviewKind = 'image' | 'text' | 'none'

function getPreviewKind(attachment: ArticleAttachmentDto): PreviewKind {
  const ct = attachment.contentType.toLowerCase()
  if (ct.startsWith('image/')) return 'image'
  if (ct === 'application/pdf') return 'none'
  if (
    ct.startsWith('text/') ||
    ct.includes('json') ||
    ct.includes('yaml') ||
    ct.includes('xml') ||
    attachment.previewContent !== undefined
  ) {
    return 'text'
  }
  return 'none'
}

function getAttachmentIcon(contentType: string) {
  const ct = contentType.toLowerCase()
  if (ct.startsWith('image/')) return FileImage
  if (ct.includes('yaml') || ct.includes('json') || ct.includes('javascript') || ct.includes('xml')) {
    return FileCode
  }
  if (ct.startsWith('text/') || ct === 'application/pdf') return FileText
  return File
}

export function ArticleAttachmentsStrip({
  attachments,
  canDelete = false,
  onDownload,
  onDelete,
}: ArticleAttachmentsStripProps) {
  const [previewAttachment, setPreviewAttachment] = useState<ArticleAttachmentDto | null>(null)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [copiedPreview, setCopiedPreview] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [loadedPreview, setLoadedPreview] = useState<{
    id: number; url?: string; text?: string; error?: string
  } | null>(null)

  useEffect(() => {
    if (!previewAttachment) return
    const kind = getPreviewKind(previewAttachment)
    const path = kind === 'image' ? previewAttachment.previewUrl
      : kind === 'text' && previewAttachment.previewContent === undefined ? previewAttachment.downloadUrl : null
    if (!path) return
    const controller = new AbortController()
    let objectUrl: string | undefined

    void fetchAttachmentPreview(path, controller.signal).then(async (blob) => {
      const text = kind === 'text' ? await blob.text() : undefined
      if (controller.signal.aborted) return
      if (kind === 'image') objectUrl = URL.createObjectURL(blob)
      setLoadedPreview({ id: previewAttachment.id, url: objectUrl, text })
    }).catch(() => {
      if (!controller.signal.aborted) setLoadedPreview({ id: previewAttachment.id, error: 'Preview unavailable.' })
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [previewAttachment])

  const handleDownload = async (attachment: ArticleAttachmentDto) => {
    setActionError(null)
    setDownloadingId(attachment.id)
    try {
      await onDownload(attachment)
    } catch {
      setActionError(`Failed to download "${attachment.originalFileName}".`)
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDelete = async (attachment: ArticleAttachmentDto) => {
    if (!onDelete) return
    setActionError(null)
    setDeletingId(attachment.id)
    try {
      await onDelete(attachment.id)
      if (previewAttachment?.id === attachment.id) {
        setPreviewAttachment(null)
      }
    } catch {
      setActionError(`Failed to delete "${attachment.originalFileName}".`)
    } finally {
      setDeletingId(null)
    }
  }

  const handleCopyPreviewText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedPreview(true)
      window.setTimeout(() => setCopiedPreview(false), 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const previewKind = previewAttachment ? getPreviewKind(previewAttachment) : 'none'
  const previewResult = loadedPreview?.id === previewAttachment?.id ? loadedPreview : null
  const previewSrc = previewAttachment?.previewDataUrl ?? previewResult?.url
  const previewText = previewAttachment?.previewContent ?? previewResult?.text

  return (
    <section
      aria-labelledby="attachments-heading"
      className="mt-8 overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
        <div className="flex items-center gap-2">
          <Paperclip className="size-3.5 text-zinc-500" />
          <h2 id="attachments-heading" className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Attachments
          </h2>
          <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal">
            {attachments.length}
          </Badge>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs text-destructive"
        >
          {actionError}
        </div>
      )}

      {attachments.length > 0 ? (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {attachments.map((attachment) => {
            const Icon = getAttachmentIcon(attachment.contentType)
            const canPreview = getPreviewKind(attachment) !== 'none'
            const isDownloading = downloadingId === attachment.id
            const isDeleting = deletingId === attachment.id

            return (
              <li
                key={attachment.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-sm border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {attachment.originalFileName}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-zinc-500">
                      <span>{formatFileSize(attachment.fileSizeBytes)}</span>
                      <span className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="truncate text-[11px]">{attachment.contentType}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {canPreview && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setLoadedPreview(null)
                        setPreviewAttachment(attachment)
                      }}
                    >
                      <Eye />
                      Preview
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={isDownloading}
                    onClick={() => handleDownload(attachment)}
                  >
                    {isDownloading ? <Loader2 className="animate-spin" /> : <Download />}
                    Download
                  </Button>
                  {canDelete && onDelete && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={isDeleting}
                      onClick={() => handleDelete(attachment)}
                      aria-label={`Delete ${attachment.originalFileName}`}
                      className="text-zinc-500 hover:text-destructive"
                    >
                      {isDeleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="px-4 py-6 text-center text-xs text-zinc-500">
          No files attached to this article.
        </div>
      )}

      {/* Inline File Preview Modal */}
      <Dialog
        open={Boolean(previewAttachment)}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null)
        }}
      >
        <DialogContent className="w-[min(48rem,calc(100vw-2rem))]">
          {previewAttachment && (
            <>
              <DialogHeader>
                <DialogTitle className="truncate">{previewAttachment.originalFileName}</DialogTitle>
                <DialogDescription>
                  {previewAttachment.contentType} · {formatFileSize(previewAttachment.fileSizeBytes)}
                </DialogDescription>
              </DialogHeader>

              <div className="min-h-0 flex-1 overflow-auto bg-zinc-50 p-4 dark:bg-zinc-900/50">
                {previewResult?.error && <p role="alert">{previewResult.error}</p>}
                {previewKind === 'image' && !previewSrc && !previewResult?.error && <p>Loading preview…</p>}
                {previewKind === 'image' && previewSrc && (
                  <div className="flex items-center justify-center rounded-md border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
                    <img
                      src={previewSrc}
                      alt={previewAttachment.originalFileName}
                      className="max-h-[55dvh] max-w-full object-contain"
                    />
                  </div>
                )}

                {previewKind === 'text' && (
                  <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
                    <div className="flex h-8 items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
                      <span className="font-mono text-[11px] text-zinc-500">
                        {previewAttachment.originalFileName}
                      </span>
                      {previewText && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => handleCopyPreviewText(previewText)}
                          className="h-6 px-1.5 font-mono text-[11px]"
                        >
                          {copiedPreview ? (
                            <>
                              <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="size-3" />
                              Copy
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                    <pre className="max-h-[52dvh] overflow-auto p-3 font-mono text-xs leading-5 text-zinc-800 dark:text-zinc-200">
                      <code>
                         {previewText ?? (previewResult?.error ? '' : 'Loading preview…')}
                      </code>
                    </pre>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewAttachment(null)}
                >
                  Close
                </Button>
                <Button
                  size="sm"
                  disabled={downloadingId === previewAttachment.id}
                  onClick={() => handleDownload(previewAttachment)}
                >
                  {downloadingId === previewAttachment.id ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Download />
                  )}
                  Download
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
