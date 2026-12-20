import { readFileSync } from 'node:fs'
import { expect, test, apiJson, newApi } from './fixtures'

interface ArticleRow {
  id: number
  title: string
  status: number
  authorId?: number
  author?: { id: number | string }
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

test.describe('Data export and import', () => {
  test('administrators export JSON/CSV with safe CSV cells and import validated files idempotently', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const adminApi = await newApi(accounts.admin.token)
    const readerApi = await newApi(accounts.reader.token)
    const importedIds: number[] = []
    try {
      const exportCategory = await apiJson<{ id: number; name: string }>(adminApi.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Export ${suffix}` },
        expectedStatus: 201,
      })
      // Seed a publishable article whose title looks like a spreadsheet formula.
      const formulaTitle = `=SUM(1,1) QA CSV ${suffix}`
      await apiJson<ArticleRow>(adminApi.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: formulaTitle,
          content: `CSV injection fixture ${suffix}`,
          categoryId: exportCategory.id,
          tags: [`qa-export-${suffix}`],
          status: 1,
        },
        expectedStatus: 201,
      })
      const articleMarker = `QA Export Marker ${suffix}`
      await apiJson<ArticleRow>(adminApi.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: articleMarker,
          content: `Export marker content ${suffix}`,
          categoryId: exportCategory.id,
          tags: [`qa-export-${suffix}`],
          status: 1,
        },
        expectedStatus: 201,
      })

      // Members are denied export/import API access.
      expect((await readerApi.api.get('/api/data/articles/export?format=json')).status()).toBe(403)

      // Paginated API export exposes the continuation header.
      const pageOneResponse = await adminApi.api.get('/api/data/articles/export?format=json&pageSize=1', {
        headers: { Authorization: `Bearer ${accounts.admin.token}` },
      })
      expect(pageOneResponse.status()).toBe(200)
      expect(pageOneResponse.headers()['x-next-after-id']).toBeTruthy()
      expect(Array.isArray(await pageOneResponse.json())).toBe(true)

      const admin = await openAs('admin')
      const page = admin.page
      await page.goto('/import-export')
      await expect(page.getByRole('heading', { name: 'Import / Export' })).toBeVisible()

      // Download articles as JSON from the UI.
      const [jsonDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download JSON' }).click(),
      ])
      expect(jsonDownload.suggestedFilename()).toMatch(/^onboardme-articles-\d{4}-\d{2}-\d{2}\.json$/)
      const jsonPath = await jsonDownload.path()
      const exported = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
        title: string
        content: string
        category: string
        tags: string[]
        status: string | number
      }[]
      expect(Array.isArray(exported)).toBe(true)
      const exportedMarker = exported.find(item => item.title === articleMarker)
      expect(exportedMarker).toBeTruthy()
      expect(exportedMarker!.category).toBe(`QA Export ${suffix}`)
      expect(exportedMarker!.tags).toContain(`qa-export-${suffix}`)
      expect(exportedMarker!.status).toBe(1)

      // Download articles as CSV and check formula-injection escaping.
      await page.locator('#export-format').selectOption('csv')
      const [csvDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download CSV' }).click(),
      ])
      expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/)
      const csvText = readFileSync(await csvDownload.path(), 'utf8')
      expect(csvText.split('\n')[0].trim()).toBe('Title,Content,Category,Tags,Status')
      expect(csvText).toContain(`"'=SUM(1,1) QA CSV ${suffix}"`)
      expect(csvText).toContain(articleMarker)

      // Download categories and tags as JSON.
      await page.locator('#export-scope').selectOption('categories-tags')
      await page.locator('#export-format').selectOption('json')
      const [taxonomyDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download JSON' }).click(),
      ])
      const taxonomy = JSON.parse(readFileSync(await taxonomyDownload.path(), 'utf8')) as {
        categories: { label: string }[]
        tags: string[]
      }
      expect(taxonomy.categories.some(item => item.label === `QA Export ${suffix}`)).toBe(true)
      expect(taxonomy.tags).toContain(`qa-export-${suffix}`)

      // Import two articles via the UI preview and confirm step.
      const importTitles = [`QA Import One ${suffix}`, `QA Import Two ${suffix}`]
      const importFile = {
        name: `qa-import-${suffix}.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify([
            {
              title: importTitles[0],
              content: `Imported body one ${suffix}`,
              category: `QA Imported ${suffix}`,
              tags: [`qa-import-${suffix}`],
              status: 'Published',
            },
            {
              title: importTitles[1],
              content: `Imported body two ${suffix}`,
              category: `QA Imported ${suffix}`,
              tags: [`qa-import-${suffix}`],
              status: 'Draft',
            },
          ]),
        ),
      }
      const fileInput = page.getByLabel('Select JSON or CSV import file')
      await fileInput.setInputFiles(importFile)
      await expect(page.getByText(importFile.name)).toBeVisible()
      await expect(page.getByText('Total: 2')).toBeVisible()
      await expect(page.getByText('Valid: 2')).toBeVisible()
      await expect(page.getByText('Rejected: 0')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Confirm Import (2 rows)' })).toBeEnabled()
      const [importResponse] = await Promise.all([
        page.waitForResponse(
          r =>
            new URL(r.url()).pathname === '/api/data/articles/import' &&
            r.request().method() === 'POST',
        ),
        page.getByRole('button', { name: 'Confirm Import (2 rows)' }).click(),
      ])
      expect(importResponse.status()).toBe(200)
      expect(await importResponse.json()).toMatchObject({ importedCount: 2, alreadyImported: false })
      await expect(page.getByText('Import completed')).toBeVisible()
      await expect(page.getByText('Imported 2 articles successfully.')).toBeVisible()

      const searchImported = await apiJson<{ items: ArticleRow[]; totalCount: number }>(
        adminApi.api,
        `/api/articles/search?query=${encodeURIComponent(suffix)}&pageSize=50`,
        { token: accounts.admin.token },
      )
      const imported = searchImported.items.filter(item => importTitles.includes(item.title))
      expect(imported).toHaveLength(2)
      expect(imported.map(item => item.status).sort()).toEqual([0, 1])
      importedIds.push(...imported.map(item => item.id))

      // Re-importing the same batch is idempotent (no duplicates).
      await fileInput.setInputFiles(importFile)
      await expect(page.getByRole('button', { name: 'Confirm Import (2 rows)' })).toBeEnabled()
      const [secondImport] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/api/data/articles/import'),
        page.getByRole('button', { name: 'Confirm Import (2 rows)' }).click(),
      ])
      expect(secondImport.status()).toBe(200)
      expect(await secondImport.json()).toMatchObject({ importedCount: 2, alreadyImported: true })
      await expect(page.getByText('This batch was already imported.')).toBeVisible()
      const afterSecond = await apiJson<{ items: ArticleRow[] }>(
        adminApi.api,
        `/api/articles/search?query=${encodeURIComponent(suffix)}&pageSize=50`,
        { token: accounts.admin.token },
      )
      expect(afterSecond.items.filter(item => importTitles.includes(item.title))).toHaveLength(2)

      // A CSV import row is also accepted through the preview UI.
      const csvImportTitle = `QA CSV Import ${suffix}`
      const csvFile = {
        name: `qa-import-${suffix}.csv`,
        mimeType: 'text/csv',
        buffer: Buffer.from(
          [
            'Title,Content,Category,Tags,Status',
            `"${csvImportTitle}","CSV imported body ${suffix}","QA Imported ${suffix}","[""qa-csv-${suffix}""]",Draft`,
          ].join('\n'),
        ),
      }
      await fileInput.setInputFiles(csvFile)
      await expect(page.getByText('Valid: 1')).toBeVisible()
      const [csvImport] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/api/data/articles/import'),
        page.getByRole('button', { name: 'Confirm Import (1 row)' }).click(),
      ])
      expect(csvImport.status()).toBe(200)
      expect(await csvImport.json()).toMatchObject({ importedCount: 1, alreadyImported: false })
      const csvSearch = await apiJson<{ items: ArticleRow[] }>(
        adminApi.api,
        `/api/articles/search?query=${encodeURIComponent(csvImportTitle)}&pageSize=10`,
        { token: accounts.admin.token },
      )
      expect(csvSearch.items).toHaveLength(1)
      expect(csvSearch.items[0].status).toBe(0)
      importedIds.push(csvSearch.items[0].id)

      // Client-side validation errors are shown clearly.
      await fileInput.setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not an import file'),
      })
      await expect(page.getByText('File validation failed')).toBeVisible()
      await expect(page.getByText(/Unsupported file format/)).toBeVisible()

      await fileInput.setInputFiles({
        name: 'bad-header.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('foo,bar\n1,2\n'),
      })
      await expect(page.getByText(/CSV header must include required columns/)).toBeVisible()

      await fileInput.setInputFiles({
        name: 'malformed.json',
        mimeType: 'application/json',
        buffer: Buffer.from('[{"title": '),
      })
      await expect(page.getByText(/Invalid JSON syntax/)).toBeVisible()

      // A file with invalid rows is shown but cannot be confirmed.
      await fileInput.setInputFiles({
        name: 'partial.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify([
            { title: 'ab', content: 'x', category: 'QA', status: 'Draft' },
            { title: `QA Partial ${suffix}`, content: 'valid', category: 'QA', status: 'Draft' },
          ]),
        ),
      })
      await expect(page.getByText('Valid: 1')).toBeVisible()
      await expect(page.getByText('Rejected: 1')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Confirm Import (1 row)' })).toBeDisabled()

      // Server-side validation rejects malformed payloads for administrators as well.
      const badApiImport = await adminApi.api.post('/api/data/articles/import', {
        headers: { Authorization: `Bearer ${accounts.admin.token}` },
        multipart: {
          file: {
            name: 'bad.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify([{ title: 'x', content: '', category: '', status: 99 }])),
          },
        },
      })
      expect(badApiImport.status()).toBe(400)
      const wrongType = await adminApi.api.post('/api/data/articles/import', {
        headers: { Authorization: `Bearer ${accounts.admin.token}` },
        multipart: {
          file: { name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('bad') },
        },
      })
      expect(wrongType.status()).toBe(400)
    } finally {
      // Clean up imported fixture articles.
      for (const id of importedIds) {
        await adminApi.api.delete(`/api/articles/${id}`, {
          headers: { Authorization: `Bearer ${accounts.admin.token}` },
        })
      }
      await adminApi.dispose()
      await readerApi.dispose()
    }
  })
})
