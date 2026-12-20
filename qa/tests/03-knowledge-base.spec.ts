import { expect, test, apiJson, newApi } from './fixtures'

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

interface Category {
  id: number
  name: string
  slug: string
}

interface Article {
  id: number
  title: string
  status: number | string
  authorId?: number
  author?: { id: number | string }
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

test.describe('Knowledge base, real-time comments and role-based views', () => {
  test('draft -> admin publish -> reader search/read/comment -> delete, with markdown/XSS safety', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const categoryName = `QA KB ${suffix}`
    const title = `QA Lifecycle Article ${suffix}`
    const tag = `qa-${suffix}`
    const markdown = [
      '## Rendered Heading',
      '',
      '**bold phrase** and `inline code`.',
      '',
      '<script>window.__qaXss = "script"</script>',
      '<img src="x" onerror="window.__qaXss = \'img\'">',
    ].join('\n')

    const adminApi = await newApi()
    const authorApi = await newApi()
    const readerApi = await newApi()
    try {
      const category = await apiJson<Category>(adminApi.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: categoryName },
        expectedStatus: 201,
      })

      // Author creates a draft through the real editor UI.
      const author = await openAs('author')
      await author.page.goto('/articles/new')
      await author.page.locator('#article-title').fill(title)
      await author.page.locator('#article-content').fill(markdown)
      await author.page.locator('#article-category').selectOption({ label: categoryName })
      await author.page.locator('#article-tag-input').fill(tag)
      await author.page.locator('#article-tag-input').press('Enter')
      await expect(author.page.getByRole('button', { name: `Remove tag ${tag}` })).toBeVisible()

      const [draftResponse] = await Promise.all([
        author.page.waitForResponse(
          r => new URL(r.url()).pathname === '/api/articles' && r.request().method() === 'POST',
        ),
        author.page.getByRole('button', { name: 'Save Draft' }).click(),
      ])
      expect(draftResponse.status()).toBe(201)
      const draft = (await draftResponse.json()) as Article
      expect(draft.status).toBe(0)
      await author.page.waitForURL(`**/articles/${draft.id}/edit`)
      await expect(author.page.locator('#article-title')).toHaveValue(title)
      await expect(author.page.getByRole('button', { name: 'Save Draft' })).toBeVisible()

      // Members do not get administrator actions in the editor.
      await expect(author.page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
      await expect(author.page.getByRole('button', { name: 'Archive', exact: true })).toHaveCount(0)
      await expect(author.page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0)
      await expect(author.page.getByRole('button', { name: 'Save Draft' })).toBeVisible()

      // The draft is not visible to other members, neither through search nor by id.
      const hidden = await apiJson<{ items: Article[]; totalCount: number }>(
        readerApi.api,
        `/api/articles/search?query=${encodeURIComponent(suffix)}`,
        { token: accounts.reader.token },
      )
      expect(hidden.items.some(item => item.id === draft.id)).toBe(false)
      const directDraft = await readerApi.api.get(`/api/articles/${draft.id}`, {
        headers: { Authorization: `Bearer ${accounts.reader.token}` },
      })
      expect(directDraft.status()).toBe(403)

      const reader = await openAs('reader')
      await reader.page.goto('/articles')
      await Promise.all([
        reader.page.waitForResponse(
          r => new URL(r.url()).pathname === '/api/articles/search',
        ),
        reader.page.getByLabel('Search articles by title, content, or tag').fill(suffix),
      ])
      await expect(reader.page.getByRole('heading', { name: 'No matching articles' })).toBeVisible()
      await expect(reader.page.getByRole('link', { name: title })).toHaveCount(0)

      // Administrator publishes the draft through the editor UI.
      const admin = await openAs('admin')
      await admin.page.goto(`/articles/${draft.id}/edit`)
      const [publishResponse] = await Promise.all([
        admin.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${draft.id}` &&
            r.request().method() === 'PUT',
        ),
        admin.page.getByRole('button', { name: 'Publish', exact: true }).click(),
      ])
      expect(publishResponse.status()).toBe(200)
      await expect(admin.page.getByText('Article published.')).toBeVisible()

      // Reader finds the published article and renders markdown without executing raw HTML.
      await reader.page.reload()
      await expect(reader.page.getByRole('link', { name: title })).toBeVisible()
      await reader.page.getByRole('link', { name: title }).click()
      await reader.page.waitForURL(`**/articles/${draft.id}`)
      await expect(reader.page.getByRole('heading', { level: 1, name: title })).toBeVisible()
      await expect(reader.page.getByRole('heading', { level: 2, name: 'Rendered Heading' })).toBeVisible()
      await expect(reader.page.getByText('bold phrase').first()).toBeVisible()
      expect(await reader.page.evaluate(() => (window as unknown as { __qaXss?: string }).__qaXss)).toBeUndefined()
      expect(await reader.page.locator('main script').count()).toBe(0)
      await expect(reader.page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0)

      // Reader posts a live comment; history persists across reload.
      const discussion = reader.page
        .getByRole('complementary', { name: 'Live Discussion' })
        .filter({ visible: true })
        .first()
      await expect(discussion.getByText('Live', { exact: true })).toBeVisible()
      const commentText = `Reader comment ${suffix}`
      await discussion.getByRole('textbox', { name: 'New comment' }).fill(commentText)
      const [commentResponse] = await Promise.all([
        reader.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${draft.id}/comments` &&
            r.request().method() === 'POST',
        ),
        discussion.getByRole('button', { name: 'Post', exact: true }).click(),
      ])
      expect(commentResponse.status()).toBe(201)
      await expect(discussion.getByText(commentText, { exact: true })).toBeVisible()
      await reader.page.reload()
      const reloadedDiscussion = reader.page
        .getByRole('complementary', { name: 'Live Discussion' })
        .filter({ visible: true })
        .first()
      await expect(reloadedDiscussion.getByText(commentText, { exact: true })).toBeVisible()

      // Member-only guard on admin page.
      await reader.page.goto('/import-export')
      await expect(reader.page.getByText('Administrator access required')).toBeVisible()
      await admin.page.goto('/import-export')
      await expect(admin.page.getByRole('heading', { name: 'Import / Export' })).toBeVisible()

      // Administrator deletes the article through the confirmation dialog.
      await admin.page.goto(`/articles/${draft.id}/edit`)
      await admin.page.getByRole('button', { name: 'Delete', exact: true }).click()
      const dialog = admin.page.getByRole('dialog', { name: 'Delete article' })
      await expect(dialog).toBeVisible()
      const [deleted] = await Promise.all([
        admin.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${draft.id}` &&
            r.request().method() === 'DELETE',
        ),
        dialog.getByRole('button', { name: 'Delete Article', exact: true }).click(),
      ])
      expect(deleted.status()).toBe(204)
      await admin.page.waitForURL('**/articles')
      const gone = await readerApi.api.get(`/api/articles/${draft.id}`, {
        headers: { Authorization: `Bearer ${accounts.reader.token}` },
      })
      expect([403, 404]).toContain(gone.status())
    } finally {
      await adminApi.dispose()
      await authorApi.dispose()
      await readerApi.dispose()
    }
  })

  test('advanced search supports keyword, category and tag filters, sorting and pagination via API and UI', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const token = accounts.admin.token
    const { api, dispose } = await newApi(token)
    const { api: anonApi, dispose: disposeAnon } = await newApi()
    try {
      const categoryA = await apiJson<Category>(api, '/api/categories', {
        method: 'POST',
        token,
        data: { name: `QA Search A ${suffix}` },
        expectedStatus: 201,
      })
      const categoryB = await apiJson<Category>(api, '/api/categories', {
        method: 'POST',
        token,
        data: { name: `QA Search B ${suffix}` },
        expectedStatus: 201,
      })
      const tagA = `qa-${suffix}-alpha`
      const tagB = `qa-${suffix}-beta`
      const createdTitles: string[] = []
      for (let index = 1; index <= 12; index++) {
        const even = index % 2 === 0
        const title = `QA Search ${suffix} ${String(index).padStart(2, '0')}`
        createdTitles.push(title)
        const created = await apiJson<Article>(api, '/api/articles', {
          method: 'POST',
          token,
          data: {
            title,
            content: `Searchable body for ${suffix} item ${index}`,
            categoryId: even ? categoryB.id : categoryA.id,
            tags: [even ? tagB : tagA],
            status: 1,
          },
          expectedStatus: 201,
        })
        expect(created.status).toBe(1)
      }
      // Two drafts share the keyword but member-facing search must hide them.
      for (let index = 1; index <= 2; index++) {
        const draft = await apiJson<Article>(api, '/api/articles', {
          method: 'POST',
          token: accounts.author.token,
          data: {
            title: `QA Hidden Draft ${suffix} ${index}`,
            content: `Searchable body for ${suffix} draft ${index}`,
            categoryId: categoryA.id,
            tags: [tagA],
            status: 1,
          },
          expectedStatus: 201,
        })
        expect(draft.status).toBe(0)
      }

      interface SearchBody {
        items: Article[]
        totalCount: number
        page: number
        pageSize: number
        totalPages: number
        hasNextPage: boolean
      }
      const search = (query: string, as: 'reader' | 'admin' | 'anon' = 'reader') =>
        apiJson<SearchBody>(
          anonApi,
          `/api/articles/search?${query}`,
          as === 'reader'
            ? { token: accounts.reader.token }
            : as === 'admin'
              ? { token }
              : {},
        )

      const base = `query=${encodeURIComponent(suffix)}`
      const firstPage = await search(`${base}&page=1&pageSize=10`)
      expect(firstPage.totalCount).toBe(12)
      expect(firstPage.items).toHaveLength(10)
      expect(firstPage.totalPages).toBe(2)
      expect(firstPage.hasNextPage).toBe(true)
      const secondPage = await search(`${base}&page=2&pageSize=10`)
      expect(secondPage.items).toHaveLength(2)
      expect(new Set([...firstPage.items, ...secondPage.items].map(a => a.id)).size).toBe(12)

      expect((await search(`${base}&categoryId=${categoryA.id}`)).totalCount).toBe(6)
      expect((await search(`${base}&tag=${encodeURIComponent(tagA)}`)).totalCount).toBe(6)
      expect((await search(`${base}&sortBy=title&sortOrder=asc&pageSize=50`)).items[0].title).toBe(
        createdTitles[0],
      )
      expect((await search(`${base}&sortBy=title&sortOrder=desc&pageSize=50`)).items[0].title).toBe(
        createdTitles[11],
      )
      expect((await search(`${base}&sortBy=unknown&pageSize=500`)).items.length).toBeLessThanOrEqual(50)
      expect((await search(base, 'anon')).totalCount).toBe(12)
      expect((await search(base, 'admin')).totalCount).toBe(14)

      const reader = await openAs('reader')
      const page = reader.page
      await page.goto('/articles')
      const searchInput = page.getByLabel('Search articles by title, content, or tag')
      const searchResponse = (query: string) =>
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.pathname === '/api/articles/search' && url.searchParams.get('query') === suffix
            ? query === ''
              ? true
              : true
            : false
        })
      await Promise.all([searchResponse(''), searchInput.fill(suffix)])
      await expect(page.getByText('Showing 1–10 of 12 articles')).toBeVisible()
      await expect(page.getByText('Page 1 / 2')).toBeVisible()
      const resultLinks = page.locator('main ul li a[href^="/articles/"]')
      await expect(resultLinks).toHaveCount(10)

      await page.getByRole('button', { name: 'Next' }).click()
      await expect(page.getByText('Showing 11–12 of 12 articles')).toBeVisible()
      await expect(page.getByText('Page 2 / 2')).toBeVisible()

      // Sorting + category filter reset pagination to page 1.
      await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/api/articles/search'),
        page.getByLabel('Sort articles').selectOption('title:asc'),
      ])
      const links = page.locator('main ul li a[href^="/articles/"]')
      await expect(links.first()).toHaveText(createdTitles[0])

      await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.pathname === '/api/articles/search' && url.searchParams.get('categoryId') === String(categoryA.id)
        }),
        page.getByLabel('Filter by category').selectOption(String(categoryA.id)),
      ])
      await expect(page.getByText('Showing 1–10 of 6 articles')).toHaveCount(0)
      await expect(page.getByText('Showing 1–6 of 6 articles')).toBeVisible()

      // Reset filters, then filter by tag.
      await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.pathname === '/api/articles/search' && !url.searchParams.has('query')
        }),
        page.getByRole('button', { name: 'Reset all' }).click(),
      ])
      await expect(page.getByLabel('Active filters')).toHaveCount(0)
      await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.pathname === '/api/articles/search' && url.searchParams.get('query') === suffix
        }),
        searchInput.fill(suffix),
      ])
      await expect(page.getByText('Showing 1–10 of 12 articles')).toBeVisible()
      await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url())
          return url.pathname === '/api/articles/search' && url.searchParams.get('tag') === tagB
        }),
        page.getByRole('button', { name: `#${tagB}` }).first().click(),
      ])
      await expect(page.getByText('Showing 1–6 of 6 articles')).toBeVisible()
      await expect(page.getByLabel('Remove tag filter ' + tagB)).toBeVisible()

      await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/api/articles/search'),
        page.getByLabel('Articles per page').selectOption('20'),
      ])
      await expect(page.getByText('Showing 1–6 of 6 articles')).toBeVisible()
      expect(new URL(page.url()).searchParams.get('pageSize')).toBe('20')
    } finally {
      await disposeAnon()
      await dispose()
    }
  })

  test('attachments validate type and magic bytes, show upload progress, respect visibility and can be deleted', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const png = Buffer.from(PNG_1X1_BASE64, 'base64')
    const admin = await newApi(accounts.admin.token)
    const author = await newApi(accounts.author.token)
    const reader = await newApi(accounts.reader.token)
    try {
      const category = await apiJson<Category>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Attach ${suffix}` },
        expectedStatus: 201,
      })
      const draft = await apiJson<Article>(author.api, '/api/articles', {
        method: 'POST',
        token: accounts.author.token,
        data: {
          title: `QA Attachments ${suffix}`,
          content: 'Attachment test body with **markdown**.',
          categoryId: category.id,
          tags: [`qa-${suffix}-attach`],
        },
        expectedStatus: 201,
      })
      expect(draft.status).toBe(0)

      const session = await openAs('author')
      const page = session.page
      await page.goto(`/articles/${draft.id}/edit`)
      const input = page.getByLabel('Upload article attachments')

      // Client-side validation rejects unsupported types.
      await input.setInputFiles({
        name: 'malware.exe',
        mimeType: 'application/x-msdownload',
        buffer: Buffer.from('MZ fake executable'),
      })
      await expect(page.getByText('File rejected')).toBeVisible()
      await expect(page.getByText(/Unsupported file type/)).toBeVisible()

      // Server-side magic byte validation rejects spoofed image content.
      const spoofed = await author.api.post(`/api/articles/${draft.id}/attachments`, {
        headers: { Authorization: `Bearer ${accounts.author.token}` },
        multipart: {
          file: { name: 'spoof.png', mimeType: 'image/png', buffer: Buffer.from('not a png') },
        },
      })
      expect(spoofed.status()).toBe(400)

      // Valid PNG upload shows a progress bar while the response is delayed.
      await page.route('**/api/articles/*/attachments', async route => {
        await new Promise(resolve => setTimeout(resolve, 900))
        await route.continue().catch(() => undefined)
      })
      const uploadResponse = page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/articles/${draft.id}/attachments` &&
          r.request().method() === 'POST',
      )
      await input.setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: png })
      await expect(page.getByRole('progressbar').first()).toBeVisible({ timeout: 8000 })
      expect((await uploadResponse).status()).toBe(201)
      await page.unroute('**/api/articles/*/attachments')
      const attached = page.getByRole('list', { name: 'Attached files' })
      await expect(attached.getByText('diagram.png')).toBeVisible()

      // Text attachment is accepted as well.
      await input.setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(`Attachment notes for ${suffix}`),
      })
      await expect(attached.getByText('notes.txt')).toBeVisible()

      const files = await apiJson<{ id: number; fileName: string; contentType: string }[]>(
        author.api,
        `/api/articles/${draft.id}/attachments`,
        { token: accounts.author.token },
      )
      const diagram = files.find(file => file.fileName === 'diagram.png')
      const notes = files.find(file => file.fileName === 'notes.txt')
      expect(diagram).toBeTruthy()
      expect(notes).toBeTruthy()

      // Draft attachments are private: other members and guests cannot download them.
      const readerDraftFile = await reader.api.get(`/api/files/${diagram!.id}`, {
        headers: { Authorization: `Bearer ${accounts.reader.token}` },
      })
      expect(readerDraftFile.status()).toBe(403)
      const guestDraftFile = await reader.api.get(`/api/files/${diagram!.id}`)
      expect(guestDraftFile.status()).toBe(403)
      const authorFile = await author.api.get(`/api/files/${diagram!.id}`, {
        headers: { Authorization: `Bearer ${accounts.author.token}` },
      })
      expect(authorFile.status()).toBe(200)
      expect(Buffer.from(await authorFile.body()).equals(png)).toBe(true)

      // Publish the draft; readers can now preview and download attachments.
      const published = await apiJson<Article>(admin.api, `/api/articles/${draft.id}/status`, {
        method: 'PATCH',
        token: accounts.admin.token,
        data: { status: 1 },
        expectedStatus: 200,
      })
      expect(published.status).toBe(1)
      const readerFile = await reader.api.get(`/api/files/${diagram!.id}`, {
        headers: { Authorization: `Bearer ${accounts.reader.token}` },
      })
      expect(readerFile.status()).toBe(200)
      expect(Buffer.from(await readerFile.body()).equals(png)).toBe(true)

      const readerPage = await openAs('reader')
      await readerPage.page.goto(`/articles/${draft.id}`)
      await expect(readerPage.page.getByRole('heading', { name: 'Attachments', exact: true })).toBeVisible()
      const attachmentItems = readerPage.page.getByRole('listitem')
      const diagramItem = attachmentItems.filter({ hasText: 'diagram.png' })
      await expect(diagramItem).toBeVisible()
      await expect(attachmentItems.filter({ hasText: 'notes.txt' })).toBeVisible()

      await diagramItem.getByRole('button', { name: 'Preview', exact: true }).click()
      const previewDialog = readerPage.page.getByRole('dialog')
      await expect(previewDialog).toBeVisible()
      await expect(previewDialog.getByRole('img').first()).toBeVisible()
      await readerPage.page.keyboard.press('Escape')
      await expect(previewDialog).toBeHidden()

      const notesItem = attachmentItems.filter({ hasText: 'notes.txt' })
      await notesItem.getByRole('button', { name: 'Preview', exact: true }).click()
      const textDialog = readerPage.page.getByRole('dialog')
      await expect(textDialog).toBeVisible()
      await expect(textDialog.getByText(`Attachment notes for ${suffix}`)).toBeVisible()
      await readerPage.page.keyboard.press('Escape')
      await expect(textDialog).toBeHidden()

      // Members cannot delete attachments on a published article.
      const forbiddenDelete = await reader.api.delete(
        `/api/articles/${draft.id}/attachments/${notes!.id}`,
        { headers: { Authorization: `Bearer ${accounts.reader.token}` } },
      )
      expect(forbiddenDelete.status()).toBe(403)

      // Administrator deletes one attachment from the editor UI.
      const adminSession = await openAs('admin')
      await adminSession.page.goto(`/articles/${draft.id}/edit`)
      const attachedForAdmin = adminSession.page.getByRole('list', { name: 'Attached files' })
      await expect(attachedForAdmin.getByText('notes.txt')).toBeVisible()
      const [deleteResponse] = await Promise.all([
        adminSession.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${draft.id}/attachments/${notes!.id}` &&
            r.request().method() === 'DELETE',
        ),
        attachedForAdmin.getByRole('button', { name: 'Delete notes.txt', exact: true }).click(),
      ])
      expect(deleteResponse.status()).toBe(204)
      await expect(attachedForAdmin.getByText('notes.txt')).toHaveCount(0)

      await readerPage.page.reload()
      await expect(readerPage.page.getByRole('listitem').filter({ hasText: 'diagram.png' })).toBeVisible()
      await expect(readerPage.page.getByRole('listitem').filter({ hasText: 'notes.txt' })).toHaveCount(0)
    } finally {
      await admin.dispose()
      await author.dispose()
      await reader.dispose()
    }
  })
})
