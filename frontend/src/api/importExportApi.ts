import {
  createArticle,
  fetchArticles,
  fetchCategoriesAndTags,
  type ArticleStatus,
} from '@/api/articlesApi'
import { ApiError, getStoredToken } from '@/api/authApi'

export type ExportFormat = 'json' | 'csv'
export type ExportScope = 'articles' | 'categories-tags'

export interface ParsedImportRow {
  line: number
  title: string
  category: string
  content: string
  excerpt?: string
  tags: string[]
  status: ArticleStatus
}

export interface RejectedImportRow {
  line: number
  reason: string
  rawPreview: string
}

export interface ImportValidationReport {
  fileName: string
  format: ExportFormat
  totalRows: number
  validRows: ParsedImportRow[]
  rejectedRows: RejectedImportRow[]
}

export interface ImportResultDto {
  importedCount: number
  skippedCount: number
  importedAtUtc: string
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

function getAuthHeaders(withJson = false): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: '*/*' }
  if (withJson) {
    headers['Content-Type'] = 'application/json'
    headers.Accept = 'application/json'
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

export async function exportWorkspaceData(
  scope: ExportScope,
  format: ExportFormat,
): Promise<{ filename: string; recordCount: number }> {
  const dateStamp = new Date().toISOString().slice(0, 10)
  const filename = `onboardme-${scope}-${dateStamp}.${format}`

  // Try backend export endpoint first
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/export?scope=${encodeURIComponent(scope)}&format=${encodeURIComponent(format)}`,
      {
        method: 'GET',
        headers: getAuthHeaders(),
      },
    )
    if (response.ok) {
      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/html')) {
        const blob = await response.blob()
        triggerDownload(blob, filename)
        const countHeader = response.headers.get('x-export-count')
        return {
          filename,
          recordCount: countHeader ? Number.parseInt(countHeader, 10) || 0 : 0,
        }
      }
    }
  } catch {
    // Fall through to client-side export generation
  }

  if (scope === 'articles') {
    const page = await fetchArticles({ page: 1, pageSize: 100 })
    const rows = page.items

    if (format === 'json') {
      const payload = JSON.stringify(
        {
          exportedAtUtc: new Date().toISOString(),
          scope,
          totalCount: rows.length,
          articles: rows.map((a) => ({
            id: a.id,
            title: a.title,
            slug: a.slug,
            category: a.category.id,
            categoryLabel: a.category.label,
            tags: a.tags,
            status: a.status,
            author: a.author.username,
            excerpt: a.excerpt,
            content: a.excerpt,
            updatedAt: a.updatedAt,
          })),
        },
        null,
        2,
      )
      triggerDownload(new Blob([payload], { type: 'application/json;charset=utf-8' }), filename)
      return { filename, recordCount: rows.length }
    }

    const header = 'title,category,tags,status,excerpt,content'
    const csvLines = rows.map((a) =>
      [
        a.title,
        a.category.id,
        a.tags.join(';'),
        a.status,
        a.excerpt,
        a.excerpt,
      ]
        .map(csvCell)
        .join(','),
    )
    triggerDownload(
      new Blob([[header, ...csvLines].join('\n') + '\n'], {
        type: 'text/csv;charset=utf-8',
      }),
      filename,
    )
    return { filename, recordCount: rows.length }
  }

  const { categories, tags } = await fetchCategoriesAndTags()
  if (format === 'json') {
    const payload = JSON.stringify(
      {
        exportedAtUtc: new Date().toISOString(),
        scope,
        categories,
        tags,
      },
      null,
      2,
    )
    triggerDownload(new Blob([payload], { type: 'application/json;charset=utf-8' }), filename)
    return { filename, recordCount: categories.length + tags.length }
  }

  const header = 'type,id,label'
  const csvLines = [
    ...categories.map((c) => ['category', c.id, c.label].map(csvCell).join(',')),
    ...tags.map((t) => ['tag', t, t].map(csvCell).join(',')),
  ]
  triggerDownload(
    new Blob([[header, ...csvLines].join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }),
    filename,
  )
  return { filename, recordCount: categories.length + tags.length }
}

export function downloadSampleImportTemplate(format: ExportFormat): void {
  if (format === 'json') {
    const sample = JSON.stringify(
      [
        {
          title: 'Local TLS & Reverse Proxy Verification',
          category: 'setup',
          tags: ['nginx', 'https', 'devops'],
          status: 'Published',
          excerpt: 'Verify HTTPS forwarding headers and SignalR WebSocket upgrades.',
          content: '## Overview\n\nConfirm Nginx forwards `X-Forwarded-Proto` and WebSocket upgrade headers cleanly.',
        },
        {
          title: 'PostgreSQL Index Tuning Guidelines',
          category: 'backend',
          tags: ['postgresql', 'ef-core'],
          status: 'Draft',
          excerpt: 'Composite index strategy for knowledge base search filters.',
          content: '## Indexing\n\nUse `EXPLAIN ANALYZE` before introducing new composite indexes.',
        },
      ],
      null,
      2,
    )
    triggerDownload(
      new Blob([sample], { type: 'application/json;charset=utf-8' }),
      'onboardme-import-sample.json',
    )
    return
  }

  const csv = [
    'title,category,tags,status,excerpt,content',
    '"Local TLS & Reverse Proxy Verification","setup","nginx;https;devops","Published","Verify HTTPS forwarding headers.","## Overview\n\nConfirm Nginx forwards headers cleanly."',
    '"PostgreSQL Index Tuning Guidelines","backend","postgresql;ef-core","Draft","Composite index strategy.","## Indexing\n\nRun EXPLAIN ANALYZE before adding indexes."',
  ].join('\n')

  triggerDownload(
    new Blob([`${csv}\n`], { type: 'text/csv;charset=utf-8' }),
    'onboardme-import-sample.csv',
  )
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        current += char
      }
    } else if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      fields.push(current)
      current = ''
    } else {
      current += char
    }
  }
  fields.push(current)
  return fields
}

function normalizeStatusValue(raw: unknown): ArticleStatus | null {
  if (raw === undefined || raw === null || raw === '') return 'Draft'
  const str = String(raw).trim().toLowerCase()
  if (str === 'draft' || str === '0') return 'Draft'
  if (str === 'published' || str === '1') return 'Published'
  if (str === 'archived' || str === '2') return 'Archived'
  return null
}

function validateRecord(
  record: Record<string, unknown>,
  line: number,
  rawPreview: string,
): { row?: ParsedImportRow; error?: RejectedImportRow } {
  const title = typeof record.title === 'string' ? record.title.trim() : ''
  const category = typeof record.category === 'string' ? record.category.trim() : ''
  const content = typeof record.content === 'string' ? record.content.trim() : ''
  const excerpt = typeof record.excerpt === 'string' ? record.excerpt.trim() : undefined

  const issues: string[] = []
  if (!title) {
    issues.push('Missing required field "title"')
  } else if (title.length > 200) {
    issues.push('Field "title" exceeds 200 characters')
  }

  if (!category) {
    issues.push('Missing required field "category"')
  } else if (category.length > 100) {
    issues.push('Field "category" exceeds 100 characters')
  }

  if (!content) {
    issues.push('Missing required field "content"')
  }

  const status = normalizeStatusValue(record.status)
  if (!status) {
    issues.push(`Invalid "status" value (${String(record.status)})`)
  }

  if (issues.length > 0 || !status) {
    return {
      error: {
        line,
        reason: issues.join('; '),
        rawPreview: rawPreview.slice(0, 120),
      },
    }
  }

  let tags: string[] = []
  if (Array.isArray(record.tags)) {
    tags = record.tags
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean)
  } else if (typeof record.tags === 'string' && record.tags.trim()) {
    tags = record.tags
      .split(/[;|]/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
  }

  return {
    row: {
      line,
      title,
      category,
      content,
      excerpt: excerpt || undefined,
      tags,
      status,
    },
  }
}

export async function parseAndValidateImportFile(
  file: File,
): Promise<ImportValidationReport> {
  if (file.size === 0) {
    throw new ApiError('Selected file is empty (0 B).', 400)
  }
  if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
    throw new ApiError('Import file exceeds the 10 MB size limit.', 400)
  }

  const lowerName = file.name.toLowerCase()
  const isJson = lowerName.endsWith('.json') || file.type === 'application/json'
  const isCsv = lowerName.endsWith('.csv') || file.type === 'text/csv'

  if (!isJson && !isCsv) {
    throw new ApiError('Unsupported file format. Upload a .json or .csv file.', 400)
  }

  const text = await file.text()
  const validRows: ParsedImportRow[] = []
  const rejectedRows: RejectedImportRow[] = []

  if (isJson) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (err) {
      throw new ApiError(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse file.'}`,
        400,
      )
    }

    const items = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          Array.isArray((parsed as { articles?: unknown }).articles)
        ? (parsed as { articles: unknown[] }).articles
        : null

    if (!items) {
      throw new ApiError(
        'JSON root must be an array of article objects or an object with an "articles" array.',
        400,
      )
    }

    items.forEach((entry, index) => {
      const line = index + 1
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        rejectedRows.push({
          line,
          reason: 'Entry is not a valid JSON object',
          rawPreview: JSON.stringify(entry).slice(0, 120),
        })
        return
      }
      const checked = validateRecord(
        entry as Record<string, unknown>,
        line,
        JSON.stringify(entry),
      )
      if (checked.row) validRows.push(checked.row)
      if (checked.error) rejectedRows.push(checked.error)
    })

    return {
      fileName: file.name,
      format: 'json',
      totalRows: items.length,
      validRows,
      rejectedRows,
    }
  }

  // CSV parsing
  const rawLines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0)

  if (rawLines.length < 2) {
    throw new ApiError('CSV file must include a header row and at least one data row.', 400)
  }

  const headers = parseCsvLine(rawLines[0]).map((h) => h.trim().toLowerCase())
  if (!headers.includes('title') || !headers.includes('category') || !headers.includes('content')) {
    throw new ApiError(
      'CSV header must include required columns: "title", "category", and "content".',
      400,
    )
  }

  for (let i = 1; i < rawLines.length; i += 1) {
    const lineNumber = i + 1
    const values = parseCsvLine(rawLines[i])
    const record: Record<string, unknown> = {}
    headers.forEach((header, colIndex) => {
      record[header] = values[colIndex] ?? ''
    })

    const checked = validateRecord(record, lineNumber, rawLines[i])
    if (checked.row) validRows.push(checked.row)
    if (checked.error) rejectedRows.push(checked.error)
  }

  return {
    fileName: file.name,
    format: 'csv',
    totalRows: rawLines.length - 1,
    validRows,
    rejectedRows,
  }
}

export async function submitBulkImport(
  rows: ParsedImportRow[],
  format: ExportFormat,
  author?: { id: number; username: string; avatarUrl?: string | null },
): Promise<ImportResultDto> {
  if (rows.length === 0) {
    throw new ApiError('No valid rows available to import.', 400)
  }

  const importLocally = async (): Promise<ImportResultDto> => {
    let importedCount = 0
    for (const row of rows) {
      await createArticle(
        {
          title: row.title,
          category: row.category,
          content: row.content,
          excerpt: row.excerpt,
          tags: row.tags,
          status: row.status,
          authorId: author?.id ?? 1,
        },
        author,
      )
      importedCount += 1
    }
    return {
      importedCount,
      skippedCount: 0,
      importedAtUtc: new Date().toISOString(),
    }
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/import`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ format, articles: rows }),
    })
  } catch {
    if (import.meta.env.DEV) {
      return importLocally()
    }
    throw new ApiError('Unable to reach the import API.', 0)
  }

  const contentType = response.headers.get('content-type') ?? ''

  if (!response.ok) {
    if (
      import.meta.env.DEV &&
      (response.status === 404 ||
        response.status === 405 ||
        (response.status >= 500 && !contentType.includes('application/json')))
    ) {
      return importLocally()
    }
    throw new ApiError(`Bulk import failed (HTTP ${response.status}).`, response.status)
  }

  if (!contentType.includes('application/json')) {
    if (import.meta.env.DEV) {
      return importLocally()
    }
    throw new ApiError('Unexpected response format from import API.', response.status)
  }

  return (await response.json()) as ImportResultDto
}
