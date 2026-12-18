import {
  formatFileSize,
  registerMockAttachment,
  removeMockAttachment,
  type ArticleAttachmentDto,
} from '@/api/articlesApi'
import { ApiError, getStoredToken } from '@/api/authApi'

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.pdf',
  '.md',
  '.markdown',
  '.txt',
  '.json',
  '.csv',
  '.yml',
  '.yaml',
  '.zip',
] as const

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
  'text/markdown',
  'text/x-markdown',
  'text/plain',
  'application/json',
  'text/csv',
  'text/yaml',
  'application/x-yaml',
  'application/yaml',
  'application/zip',
  'application/x-zip-compressed',
])

export const ATTACHMENT_ACCEPT_ATTRIBUTE = ALLOWED_ATTACHMENT_EXTENSIONS.join(',')

export type FileValidationResult =
  | { valid: true }
  | { valid: false; reason: string }

function getFileExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.')
  if (dotIndex < 0) return ''
  return filename.slice(dotIndex).toLowerCase()
}

export function validateAttachmentFile(file: File): FileValidationResult {
  if (!file.name || file.name.trim().length === 0) {
    return { valid: false, reason: 'File name is missing.' }
  }

  if (file.name.length > 255) {
    return {
      valid: false,
      reason: 'File name exceeds the 255-character limit.',
    }
  }

  if (file.size === 0) {
    return { valid: false, reason: 'File is empty (0 B).' }
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      valid: false,
      reason: `File size (${formatFileSize(file.size)}) exceeds the 10 MB limit.`,
    }
  }

  const ext = getFileExtension(file.name)
  const extensionAllowed = (ALLOWED_ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext)
  const mimeAllowed = file.type ? ALLOWED_ATTACHMENT_MIME_TYPES.has(file.type.toLowerCase()) : false

  if (!extensionAllowed && !mimeAllowed) {
    return {
      valid: false,
      reason: `Unsupported file type (${ext || file.type || 'unknown'}). Allowed: images, PDF, MD/TXT, JSON/CSV/YAML, ZIP.`,
    }
  }

  return { valid: true }
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

let nextMockAttachmentId = 9000

function readFilePreview(
  file: File,
): Promise<{ previewContent?: string; previewDataUrl?: string }> {
  return new Promise((resolve) => {
    const ext = getFileExtension(file.name)
    const isImage = file.type.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)
    const isText =
      file.type.startsWith('text/') ||
      ['.md', '.markdown', '.txt', '.json', '.csv', '.yml', '.yaml'].includes(ext)

    if (!isImage && !isText) {
      resolve({})
      return
    }

    const reader = new FileReader()
    reader.onerror = () => resolve({})
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : undefined
      if (isImage) {
        resolve({ previewDataUrl: result })
      } else {
        resolve({ previewContent: result })
      }
    }

    if (isImage) {
      reader.readAsDataURL(file)
    } else {
      reader.readAsText(file)
    }
  })
}

async function simulateDevAttachmentUpload(
  articleId: number,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ArticleAttachmentDto> {
  onProgress?.(20)
  const preview = await readFilePreview(file)
  await new Promise((resolve) => window.setTimeout(resolve, 140))
  onProgress?.(65)
  await new Promise((resolve) => window.setTimeout(resolve, 140))
  onProgress?.(100)

  const id = ++nextMockAttachmentId
  const ext = getFileExtension(file.name)
  const inferredContentType =
    file.type ||
    (ext === '.md' || ext === '.markdown'
      ? 'text/markdown'
      : ext === '.yml' || ext === '.yaml'
        ? 'text/yaml'
        : ext === '.json'
          ? 'application/json'
          : ext === '.csv'
            ? 'text/csv'
            : ext === '.pdf'
              ? 'application/pdf'
              : ext === '.zip'
                ? 'application/zip'
                : 'application/octet-stream')

  const attachment: ArticleAttachmentDto = {
    id,
    originalFileName: file.name,
    contentType: inferredContentType,
    fileSizeBytes: file.size,
    createdAtUtc: new Date().toISOString(),
    downloadUrl: `/api/articles/${articleId}/attachments/${id}/download`,
    previewContent: preview.previewContent,
    previewDataUrl: preview.previewDataUrl,
  }

  registerMockAttachment(articleId, attachment)
  return attachment
}

export async function uploadAttachment(
  articleId: number,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ArticleAttachmentDto> {
  const validation = validateAttachmentFile(file)
  if (!validation.valid) {
    throw new ApiError(validation.reason, 400)
  }

  const token = getStoredToken()
  const formData = new FormData()
  formData.append('file', file)
  formData.append('type', 'ArticleAttachment')

  const endpoint = `${API_BASE_URL}/api/articles/${articleId}/attachments`

  try {
    const result = await new Promise<ArticleAttachmentDto>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', endpoint, true)
      xhr.setRequestHeader('Accept', 'application/json')
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const percent = Math.min(99, Math.round((event.loaded / event.total) * 100))
          onProgress?.(percent)
        }
      }

      xhr.onerror = () => {
        reject(new ApiError('Network error while uploading attachment.', 0))
      }

      xhr.onload = () => {
        const contentType = xhr.getResponseHeader('content-type') ?? ''
        if (xhr.status >= 200 && xhr.status < 300) {
          if (!contentType.includes('application/json')) {
            reject(new ApiError('Unexpected non-JSON upload response.', xhr.status))
            return
          }
          try {
            const parsed = JSON.parse(xhr.responseText) as ArticleAttachmentDto
            onProgress?.(100)
            resolve(parsed)
          } catch {
            reject(new ApiError('Invalid JSON response from upload endpoint.', xhr.status))
          }
          return
        }

        let message = `Upload failed (HTTP ${xhr.status}).`
        if (contentType.includes('application/json')) {
          try {
            const body = JSON.parse(xhr.responseText) as { message?: string; title?: string }
            message = body.message ?? body.title ?? message
          } catch {
            // Keep default message
          }
        }
        reject(new ApiError(message, xhr.status))
      }

      xhr.send(formData)
    })

    return result
  } catch (error) {
    const isDevFallbackCandidate =
      import.meta.env.DEV &&
      error instanceof ApiError &&
      (error.status === 0 || error.status === 404 || error.status === 405 || error.status >= 500)

    if (isDevFallbackCandidate) {
      return simulateDevAttachmentUpload(articleId, file, onProgress)
    }

    throw error
  }
}

export async function deleteAttachment(
  fileId: number,
  articleId?: number,
): Promise<void> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const endpoint =
    articleId !== undefined
      ? `${API_BASE_URL}/api/articles/${articleId}/attachments/${fileId}`
      : `${API_BASE_URL}/api/files/${fileId}`

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'DELETE',
      headers,
    })
  } catch {
    if (import.meta.env.DEV) {
      removeMockAttachment(fileId, articleId)
      return
    }
    throw new ApiError('Unable to reach the files API.', 0)
  }

  if (!response.ok) {
    if (
      import.meta.env.DEV &&
      (response.status === 404 || response.status === 405 || response.status >= 500)
    ) {
      removeMockAttachment(fileId, articleId)
      return
    }
    throw new ApiError(`Failed to delete attachment (HTTP ${response.status}).`, response.status)
  }

  removeMockAttachment(fileId, articleId)
}
