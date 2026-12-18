import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react'
import { ApiError } from '@/api/authApi'
import {
  downloadSampleImportTemplate,
  exportWorkspaceData,
  parseAndValidateImportFile,
  submitBulkImport,
  type ExportFormat,
  type ExportScope,
  type ImportResultDto,
  type ImportValidationReport,
} from '@/api/importExportApi'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { useAuth } from '@/context/useAuth'
import { cn } from '@/lib/utils'

export function ImportExportPage() {
  const { user } = useAuth()
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Export state
  const [exportFormat, setExportFormat] = useState<ExportFormat>('json')
  const [exportScope, setExportScope] = useState<ExportScope>('articles')
  const [isExporting, setIsExporting] = useState(false)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  // Import state
  const [isDragOver, setIsDragOver] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [report, setReport] = useState<ImportValidationReport | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importResult, setImportResult] = useState<ImportResultDto | null>(null)

  const handleExport = async () => {
    setExportError(null)
    setExportNotice(null)
    setIsExporting(true)
    try {
      const result = await exportWorkspaceData(exportScope, exportFormat)
      setExportNotice(
        result.recordCount > 0
          ? `Downloaded ${result.filename} (${result.recordCount} records).`
          : `Downloaded ${result.filename}.`,
      )
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : 'Export failed. Please try again.')
    } finally {
      setIsExporting(false)
    }
  }

  const handleImportFile = async (file: File) => {
    setParseError(null)
    setImportError(null)
    setImportResult(null)
    setReport(null)
    setIsParsing(true)
    try {
      const parsed = await parseAndValidateImportFile(file)
      setReport(parsed)
    } catch (err) {
      setParseError(err instanceof ApiError ? err.message : 'Unable to parse selected file.')
    } finally {
      setIsParsing(false)
    }
  }

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      void handleImportFile(file)
    }
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      void handleImportFile(file)
    }
  }

  const handleConfirmImport = async () => {
    if (!report || report.validRows.length === 0 || report.rejectedRows.length > 0) return
    setImportError(null)
    setIsImporting(true)
    try {
      const result = await submitBulkImport(report.validRows)
      setImportResult(result)
      setReport(null)
    } catch (err) {
      setImportError(err instanceof ApiError ? err.message : 'Bulk import failed.')
    } finally {
      setIsImporting(false)
    }
  }

  if (user?.role !== 'Admin') {
    return <Alert><AlertTitle>Administrator access required</AlertTitle>
      <AlertDescription>Only administrators can import or export workspace data.</AlertDescription></Alert>
  }

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Page Header */}
      <div className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Import / Export
          </h1>
          <Badge variant="outline" className="h-5 rounded-sm px-1.5 font-mono text-[10px] font-normal">
            JSON · CSV
          </Badge>
        </div>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Export knowledge base records for offline backup or validate and bulk-import articles from
          JSON/CSV files.
        </p>
      </div>

      {/* Section 1: Data Export */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Data Export
          </h2>
          <span className="font-mono text-[11px] text-zinc-500">GET /api/data/articles/export</span>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="export-scope">Export scope</Label>
              <NativeSelect
                id="export-scope"
                value={exportScope}
                disabled={isExporting}
                onChange={(e) => setExportScope(e.target.value as ExportScope)}
                className="w-full"
              >
                <option value="articles">All Articles</option>
                <option value="categories-tags">Categories &amp; Tags</option>
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="export-format">File format</Label>
              <NativeSelect
                id="export-format"
                value={exportFormat}
                disabled={isExporting}
                onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                className="w-full"
              >
                <option value="json">JSON (.json)</option>
                <option value="csv">CSV (.csv)</option>
              </NativeSelect>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <p className="font-mono text-xs text-zinc-500">
              {exportScope === 'articles'
                ? 'Fields: id, title, slug, category, tags, status, author, excerpt, content, updatedAt'
                : 'Fields: categories (id, label) and unique workspace tags'}
            </p>
            <Button size="sm" disabled={isExporting} onClick={() => void handleExport()}>
              {isExporting ? <Loader2 className="animate-spin" /> : <Download />}
              <span>Download {exportFormat.toUpperCase()}</span>
            </Button>
          </div>

          {exportNotice && (
            <Alert className="items-center justify-between py-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-mono text-xs">{exportNotice}</span>
              </div>
              <Button variant="ghost" size="icon-xs" onClick={() => setExportNotice(null)}>
                <X />
              </Button>
            </Alert>
          )}

          {exportError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{exportError}</AlertDescription>
            </Alert>
          )}
        </div>
      </div>

      {/* Section 2: Bulk Import */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Bulk Import Articles
          </h2>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => downloadSampleImportTemplate('json')}
              className="font-mono text-[11px] text-zinc-500"
            >
              <FileJson className="size-3" />
              Sample .json
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => downloadSampleImportTemplate('csv')}
              className="font-mono text-[11px] text-zinc-500"
            >
              <FileSpreadsheet className="size-3" />
              Sample .csv
            </Button>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {/* Dropzone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={cn(
              'flex flex-col items-center justify-center rounded-md border border-dashed px-4 py-7 text-center transition-colors',
              isDragOver
                ? 'border-zinc-900 bg-zinc-100/70 dark:border-zinc-300 dark:bg-zinc-900'
                : 'border-zinc-300 bg-zinc-50/50 hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900/40 dark:hover:border-zinc-600',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              onChange={handleFileInputChange}
              aria-label="Select JSON or CSV import file"
              className="sr-only"
            />
            <span className="flex size-9 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
              {isParsing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            </span>
            <p className="mt-2.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Drop a <span className="font-mono text-xs">.json</span> or{' '}
              <span className="font-mono text-xs">.csv</span> file here, or{' '}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer underline underline-offset-4 hover:opacity-80"
              >
                browse files
              </button>
            </p>
            <p className="mt-1 font-mono text-xs text-zinc-500">
               Required: title, category, content · Up to 250 rows and 5 MiB
            </p>
          </div>

          {parseError && (
            <Alert variant="destructive">
              <AlertCircle />
              <div>
                <AlertTitle>File validation failed</AlertTitle>
                <AlertDescription className="font-mono text-xs">{parseError}</AlertDescription>
              </div>
            </Alert>
          )}

          {importError && (
            <Alert variant="destructive">
              <AlertCircle />
              <div>
                <AlertTitle>Import failed</AlertTitle>
                <AlertDescription>{importError}</AlertDescription>
              </div>
            </Alert>
          )}

          {importResult && (
            <Alert className="items-center justify-between">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <AlertTitle>Import completed</AlertTitle>
                  <AlertDescription className="font-mono text-xs">
                    {importResult.alreadyImported
                      ? 'This batch was already imported.'
                      : `Imported ${importResult.importedCount} ${importResult.importedCount === 1 ? 'article' : 'articles'} successfully.`}
                  </AlertDescription>
                </div>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link to="/articles">View Knowledge Base</Link>
              </Button>
            </Alert>
          )}

          {/* Validation Summary & Preview */}
          {report && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {report.fileName}
                  </span>
                  <Badge variant="outline" className="h-5 rounded-sm px-1.5 font-mono text-[10px]">
                    {report.format.toUpperCase()}
                  </Badge>
                  <span className="text-zinc-400">|</span>
                  <span className="text-zinc-600 dark:text-zinc-300">
                    Total: {report.totalRows}
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Valid: {report.validRows.length}
                  </span>
                  <span
                    className={
                      report.rejectedRows.length > 0
                        ? 'text-destructive'
                        : 'text-zinc-400'
                    }
                  >
                    Rejected: {report.rejectedRows.length}
                  </span>
                </div>

                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setReport(null)}
                  className="text-zinc-500"
                >
                  <X />
                  Clear
                </Button>
              </div>

              {/* Rejected Rows with Line-Level Errors */}
              {report.rejectedRows.length > 0 && (
                <div className="overflow-hidden rounded-md border border-destructive/40 bg-destructive/5">
                  <div className="border-b border-destructive/30 px-3.5 py-2 font-mono text-xs font-medium text-destructive">
                    Validation errors ({report.rejectedRows.length}{' '}
                    {report.rejectedRows.length === 1 ? 'row' : 'rows'} will be skipped)
                  </div>
                  <ul className="max-h-44 divide-y divide-destructive/20 overflow-y-auto font-mono text-xs">
                    {report.rejectedRows.map((rejected) => (
                      <li key={`${rejected.line}-${rejected.reason}`} className="px-3.5 py-2">
                        <span className="font-semibold text-destructive">
                          Line {rejected.line}:
                        </span>{' '}
                        <span className="text-zinc-800 dark:text-zinc-200">{rejected.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Valid Rows Preview Table */}
              {report.validRows.length > 0 && (
                <div className="overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
                  <div className="border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
                    Schema Preview ({Math.min(report.validRows.length, 5)} of{' '}
                    {report.validRows.length} valid rows)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-zinc-200 bg-zinc-50/50 font-mono text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/30">
                        <tr>
                          <th className="px-3 py-2 font-medium">Line</th>
                          <th className="px-3 py-2 font-medium">Title</th>
                          <th className="px-3 py-2 font-medium">Category</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                          <th className="px-3 py-2 font-medium">Tags</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {report.validRows.slice(0, 5).map((row) => (
                          <tr key={row.line}>
                            <td className="px-3 py-2 font-mono text-zinc-400">#{row.line}</td>
                            <td className="max-w-xs truncate px-3 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                              {row.title}
                            </td>
                            <td className="px-3 py-2 font-mono text-zinc-600 dark:text-zinc-400">
                              {row.category}
                            </td>
                            <td className="px-3 py-2 font-mono text-zinc-600 dark:text-zinc-400">
                              {row.status}
                            </td>
                            <td className="px-3 py-2 font-mono text-zinc-500">
                              {row.tags.length > 0
                                ? row.tags.map((t) => `#${t}`).join(' ')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isImporting}
                  onClick={() => setReport(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                   disabled={isImporting || report.validRows.length === 0 || report.rejectedRows.length > 0}
                  onClick={() => void handleConfirmImport()}
                >
                  {isImporting ? <Loader2 className="animate-spin" /> : <Upload />}
                  <span>
                    Confirm Import ({report.validRows.length}{' '}
                    {report.validRows.length === 1 ? 'row' : 'rows'})
                  </span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
