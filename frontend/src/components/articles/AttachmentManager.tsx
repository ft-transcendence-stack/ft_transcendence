import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  AlertCircle,
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { formatFileSize, type ArticleAttachmentDto } from '@/api/articlesApi'
import {
  ATTACHMENT_ACCEPT_ATTRIBUTE,
  validateAttachmentFile,
} from '@/api/filesApi'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface UploadingFileItem {
  localId: string
  fileName: string
  fileSizeBytes: number
  progress: number
}

export interface QueuedFileItem {
  localId: string
  file: File
  thumbnailUrl?: string
}

interface AttachmentManagerProps {
  attachments: ArticleAttachmentDto[]
  uploadingFiles: UploadingFileItem[]
  queuedFiles: QueuedFileItem[]
  isSavedArticle: boolean
  disabled?: boolean
  onFilesAccepted: (files: File[]) => void
  onRemoveQueuedFile: (localId: string) => void
  onDeleteAttachment: (attachmentId: number) => Promise<void>
}

function getFileIcon(contentType: string, fileName: string) {
  const ct = contentType.toLowerCase()
  const lowerName = fileName.toLowerCase()
  if (ct.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/.test(lowerName)) {
    return FileImage
  }
  if (ct.includes('zip') || lowerName.endsWith('.zip')) {
    return FileArchive
  }
  if (
    ct.includes('json') ||
    ct.includes('yaml') ||
    ct.includes('csv') ||
    /\.(json|ya?ml|csv)$/.test(lowerName)
  ) {
    return FileCode
  }
  if (ct.startsWith('text/') || ct === 'application/pdf' || /\.(pdf|md|markdown|txt)$/.test(lowerName)) {
    return FileText
  }
  return File
}

export function AttachmentManager({
  attachments,
  uploadingFiles,
  queuedFiles,
  isSavedArticle,
  disabled = false,
  onFilesAccepted,
  onRemoveQueuedFile,
  onDeleteAttachment,
}: AttachmentManagerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [validationErrors, setValidationErrors] = useState<string[]>([])
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const totalCount = attachments.length + queuedFiles.length

  const processFileList = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return
    const validFiles: File[] = []
    const rejected: string[] = []

    for (const file of Array.from(fileList)) {
      const check = validateAttachmentFile(file)
      if (check.valid) {
        validFiles.push(file)
      } else {
        rejected.push(`${file.name}: ${check.reason}`)
      }
    }

    setValidationErrors(rejected)
    if (validFiles.length > 0) {
      onFilesAccepted(validFiles)
    }
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    processFileList(event.target.files)
    event.target.value = ''
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!disabled) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    processFileList(event.dataTransfer.files)
  }

  const handleDelete = async (attachment: ArticleAttachmentDto) => {
    setDeleteError(null)
    setDeletingId(attachment.id)
    try {
      await onDeleteAttachment(attachment.id)
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : `Failed to delete "${attachment.originalFileName}".`,
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          <Paperclip className="size-3.5 text-zinc-400" />
          Attachments
        </span>
        <Badge variant="outline" className="h-4 rounded-sm px-1.5 font-mono text-[10px] font-normal">
          {totalCount}
        </Badge>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center rounded-md border border-dashed px-3 py-4 text-center transition-colors',
          disabled
            ? 'cursor-not-allowed border-zinc-200 bg-zinc-50/50 opacity-60 dark:border-zinc-800 dark:bg-zinc-900/30'
            : isDragOver
              ? 'border-zinc-900 bg-zinc-100/70 dark:border-zinc-300 dark:bg-zinc-900'
              : 'border-zinc-300 bg-zinc-50/50 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900/40 dark:hover:border-zinc-600',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT_ATTRIBUTE}
          disabled={disabled}
          onChange={handleInputChange}
          aria-label="Upload article attachments"
          className="sr-only"
        />

        <span className="flex size-8 items-center justify-center rounded-sm border border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
          <Upload className="size-4" />
        </span>

        <p className="mt-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Drop files here or{' '}
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="cursor-pointer text-zinc-900 underline underline-offset-4 hover:opacity-80 disabled:cursor-not-allowed dark:text-zinc-100"
          >
            browse
          </button>
        </p>

        <p className="mt-1 font-mono text-[10px] leading-4 text-zinc-400">
          Images, PDF, MD/TXT, JSON/CSV/YAML, ZIP · Max 10 MB
        </p>

        {!isSavedArticle && (
          <p className="mt-1 font-mono text-[10px] text-zinc-500">
            Selected files upload automatically when you save
          </p>
        )}
      </div>

      {/* Inline Validation Errors */}
      {validationErrors.length > 0 && (
        <Alert variant="destructive" className="p-2.5">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium">File rejected</p>
              <button
                type="button"
                onClick={() => setValidationErrors([])}
                aria-label="Dismiss validation errors"
                className="cursor-pointer opacity-75 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <AlertDescription className="mt-1 space-y-1 font-mono text-[11px]">
              {validationErrors.map((err, idx) => (
                <p key={idx} className="break-words">
                  {err}
                </p>
              ))}
            </AlertDescription>
          </div>
        </Alert>
      )}

      {deleteError && (
        <p role="alert" className="font-mono text-[11px] text-destructive">
          {deleteError}
        </p>
      )}

      {/* Active Upload Progress List */}
      {uploadingFiles.length > 0 && (
        <ul
          aria-label="Uploading files"
          className="divide-y divide-zinc-200 overflow-hidden rounded-md border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950"
        >
          {uploadingFiles.map((item) => (
            <li key={item.localId} className="space-y-1.5 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                  {item.fileName}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                  {item.progress}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={item.progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Uploading ${item.fileName}`}
                className="h-1.5 w-full overflow-hidden rounded-xs bg-zinc-200 dark:bg-zinc-800"
              >
                <div
                  className="h-full bg-zinc-900 transition-[width] duration-150 dark:bg-zinc-100"
                  style={{ width: `${item.progress}%` }}
                />
              </div>
              <p className="font-mono text-[10px] text-zinc-400">
                {formatFileSize(item.fileSizeBytes)} · Uploading...
              </p>
            </li>
          ))}
        </ul>
      )}

      {/* Queued Files (for unsaved new articles) */}
      {queuedFiles.length > 0 && (
        <ul
          aria-label="Files queued for upload"
          className="divide-y divide-zinc-200 overflow-hidden rounded-md border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950"
        >
          {queuedFiles.map((item) => {
            const Icon = getFileIcon(item.file.type, item.file.name)
            return (
              <li
                key={item.localId}
                className="flex items-center justify-between gap-2 px-2.5 py-2"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.file.name}
                      className="size-7 shrink-0 rounded-sm border border-zinc-200 object-cover dark:border-zinc-800"
                    />
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-sm border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                      <Icon className="size-3.5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {item.file.name}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {formatFileSize(item.file.size)} · Pending save
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={disabled}
                  onClick={() => onRemoveQueuedFile(item.localId)}
                  aria-label={`Remove queued file ${item.file.name}`}
                  className="shrink-0 text-zinc-400 hover:text-destructive"
                >
                  <X />
                </Button>
              </li>
            )
          })}
        </ul>
      )}

      {/* Attached Files List */}
      {attachments.length > 0 ? (
        <ul
          aria-label="Attached files"
          className="divide-y divide-zinc-200 overflow-hidden rounded-md border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950"
        >
          {attachments.map((attachment) => {
            const Icon = getFileIcon(attachment.contentType, attachment.originalFileName)
            const isDeleting = deletingId === attachment.id
            const showThumb =
              attachment.contentType.startsWith('image/') && Boolean(attachment.previewDataUrl)

            return (
              <li
                key={attachment.id}
                className="flex items-center justify-between gap-2 px-2.5 py-2"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {showThumb ? (
                    <img
                      src={attachment.previewDataUrl}
                      alt={attachment.originalFileName}
                      className="size-7 shrink-0 rounded-sm border border-zinc-200 bg-white object-cover dark:border-zinc-800 dark:bg-zinc-950"
                    />
                  ) : (
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-sm border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                      <Icon className="size-3.5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {attachment.originalFileName}
                    </p>
                    <p className="font-mono text-xs text-zinc-500">
                      {formatFileSize(attachment.fileSizeBytes)}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={disabled || isDeleting}
                  onClick={() => void handleDelete(attachment)}
                  aria-label={`Delete ${attachment.originalFileName}`}
                  className="shrink-0 text-zinc-400 hover:text-destructive"
                >
                  {isDeleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        queuedFiles.length === 0 &&
        uploadingFiles.length === 0 && (
          <p className="text-xs text-zinc-400">No files attached yet.</p>
        )
      )}
    </div>
  )
}
