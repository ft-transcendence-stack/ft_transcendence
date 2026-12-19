import { fetchCategoriesAndTags, type ArticleStatus } from '@/api/articlesApi'
import { ApiError, getStoredToken, parseErrorResponse } from '@/api/authApi'
import { API_BASE_URL } from '@/api/config'
import { ARTICLES_CHANGED_EVENT, emitWorkspaceEvent } from '@/lib/events'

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
  alreadyImported: boolean
}

const MAX_IMPORT_FILE_SIZE_BYTES = 5 * 1024 * 1024
const MAX_IMPORT_ROWS = 250

function getAuthHeaders(): Record<string, string> {
  const token = getStoredToken()
  const headers: Record<string, string> = { Accept: '*/*' }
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
  const prefix = /^(?:['\t\r\n]|\s*[=+\-@])/.test(value) ? "'" : ''
  return `"${prefix}${value.replace(/"/g, '""')}"`
}

export async function exportWorkspaceData(
  scope: ExportScope,
  format: ExportFormat,
): Promise<{ filename: string; recordCount: number }> {
  const dateStamp = new Date().toISOString().slice(0, 10)
  const filename = `onboardme-${scope}-${dateStamp}.${format}`

  if (scope === 'articles') {
    const jsonRows: unknown[] = []
    const csvChunks: string[] = []
    let afterId = 0
    let recordCount = 0
    while (true) {
      const response = await fetch(`${API_BASE_URL}/api/data/articles/export?format=${format}&afterId=${afterId}`, {
        headers: getAuthHeaders(),
      })
      if (!response.ok) throw await parseErrorResponse(response)
      if (format === 'json') {
        const rows = (await response.json()) as unknown[]
        jsonRows.push(...rows)
        recordCount += rows.length
      } else {
        const csv = await response.text()
        recordCount += Math.max(0, parseCsvRows(csv).length - 1)
        csvChunks.push(afterId === 0 ? csv : csv.slice(csv.indexOf('\n') + 1))
      }
      const nextId = Number(response.headers.get('X-Next-After-Id'))
      if (!Number.isSafeInteger(nextId) || nextId <= afterId) break
      afterId = nextId
    }
    const blob = format === 'json'
      ? new Blob([JSON.stringify(jsonRows, null, 2)], { type: 'application/json' })
      : new Blob(csvChunks, { type: 'text/csv;charset=utf-8' })
    triggerDownload(blob, filename)
    return { filename, recordCount }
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

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let fields: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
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
    } else if (char === ',' || char === '\n' || char === '\r') {
      fields.push(current)
      current = ''
      if (char !== ',') {
        if (fields.some((field) => field.trim())) rows.push(fields)
        fields = []
        if (char === '\r' && text[i + 1] === '\n') i += 1
      }
    } else {
      current += char
    }
  }
  if (inQuotes) throw new ApiError('CSV contains an unclosed quoted field.', 400)
  if (fields.length || current.trim()) rows.push([...fields, current])
  return rows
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
  const content = typeof record.content === 'string' ? record.content : ''
  const excerpt = typeof record.excerpt === 'string' ? record.excerpt.trim() : undefined

  const issues: string[] = []
  if (title.length < 3) {
    issues.push('Field "title" requires at least 3 characters')
  } else if (title.length > 200) {
    issues.push('Field "title" exceeds 200 characters')
  }

  if (!category) {
    issues.push('Missing required field "category"')
  } else if (category.length > 100) {
    issues.push('Field "category" exceeds 100 characters')
  }

  if (!content.trim()) {
    issues.push('Missing required field "content"')
  } else if (content.length > 1_000_000) {
    issues.push('Field "content" exceeds 1,000,000 characters')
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
    if (record.tags.some((tag) => typeof tag !== 'string')) {
      return { error: { line, reason: 'Tags must be strings.', rawPreview: rawPreview.slice(0, 120) } }
    }
    tags = record.tags
      .map((tag: string) => tag.trim())
      .filter(Boolean)
  } else if (typeof record.tags === 'string' && record.tags.trim()) {
    tags = record.tags
      .split(/[;|]/)
      .map((t) => t.trim())
      .filter(Boolean)
  } else if (record.tags != null && record.tags !== '') {
    return { error: { line, reason: 'Tags must be an array or a delimited list.', rawPreview: rawPreview.slice(0, 120) } }
  }

  if (tags.length > 20 || tags.some((tag) => tag.length > 50)) {
    return { error: { line, reason: 'Use at most 20 tags of 50 characters or fewer.', rawPreview: rawPreview.slice(0, 120) } }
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
    throw new ApiError('Import file exceeds the 5 MiB size limit.', 400)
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

    if (!items.length || items.length > MAX_IMPORT_ROWS) throw new ApiError('Import requires between 1 and 250 articles.', 400)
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
  const rawLines = parseCsvRows(text)

  if (rawLines.length < 2) {
    throw new ApiError('CSV file must include a header row and at least one data row.', 400)
  }

  if (rawLines.length - 1 > MAX_IMPORT_ROWS) throw new ApiError('Import requires at most 250 articles.', 400)
  const headers = rawLines[0].map((h) => h.trim().toLowerCase())
  if (!headers.includes('title') || !headers.includes('category') || !headers.includes('content')) {
    throw new ApiError(
      'CSV header must include required columns: "title", "category", and "content".',
      400,
    )
  }

  for (let i = 1; i < rawLines.length; i += 1) {
    const lineNumber = i + 1
    const values = rawLines[i]
    if (values.length !== headers.length) {
      rejectedRows.push({ line: lineNumber, reason: 'CSV fields do not match the header.', rawPreview: values.join(',').slice(0, 120) })
      continue
    }
    const record: Record<string, unknown> = {}
    headers.forEach((header, colIndex) => {
      const value = values[colIndex]
      record[header] = /^'(?:['\t\r\n]|\s*[=+\-@])/.test(value) ? value.slice(1) : value
    })
    if (typeof record.tags === 'string' && record.tags.startsWith('[')) {
      try {
        record.tags = JSON.parse(record.tags)
      } catch {
        rejectedRows.push({ line: lineNumber, reason: 'The tags column contains an invalid JSON array.', rawPreview: values.join(',').slice(0, 120) })
        continue
      }
    }

    const checked = validateRecord(record, lineNumber, values.join(','))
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

export async function submitBulkImport(rows: ParsedImportRow[]): Promise<ImportResultDto> {
  if (!rows.length || rows.length > MAX_IMPORT_ROWS) throw new ApiError('Import requires between 1 and 250 articles.', 400)
  const statuses: Record<ArticleStatus, number> = { Draft: 0, Published: 1, Archived: 2 }
  const data = rows.map(({ title, category, content, tags, status }) => ({
    title, category, content, tags, status: statuses[status],
  }))
  const file = new Blob([JSON.stringify(data)], { type: 'application/json' })
  if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) throw new ApiError('Import exceeds 5 MiB after parsing.', 400)
  const form = new FormData()
  form.append('file', file, 'articles.json')
  const response = await fetch(`${API_BASE_URL}/api/data/articles/import`, {
    method: 'POST', headers: getAuthHeaders(), body: form,
  })
  if (!response.ok) throw await parseErrorResponse(response)
  const result = (await response.json()) as ImportResultDto
  emitWorkspaceEvent(ARTICLES_CHANGED_EVENT)
  return result
}
