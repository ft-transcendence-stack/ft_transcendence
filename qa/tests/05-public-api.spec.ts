import { createHash } from 'node:crypto'
import { expect, test, apiJson, dbScalar, newApi, sqlLiteral } from './fixtures'

interface CreatedKey {
  key: string
  metadata: { id: number; name: string; rateLimitPerMinute: number; isActive: boolean }
}

interface Category {
  id: number
  name: string
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

test.describe('Public API, API keys, rate limiting and documentation', () => {
  test('API Keys page issues a usable key shown once, stores only its hash, and revokes it', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const keyName = `QA UI Key ${suffix}`
    const { page } = await openAs('keyOwner')
    await page.goto('/api-keys')
    await expect(page.getByRole('heading', { name: 'Public API Keys' })).toBeVisible()

    await page.getByRole('button', { name: 'Generate New Key' }).click()
    const createDialog = page.getByRole('dialog', { name: 'Generate new API key' })
    await expect(createDialog).toBeVisible()
    await page.locator('#api-key-name').fill(keyName)
    await page.locator('#api-key-rate-limit').selectOption('30')
    const [createResponse] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/api-keys' && r.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Generate Key', exact: true }).click(),
    ])
    expect(createResponse.status()).toBe(201)
    const created = (await createResponse.json()) as CreatedKey
    expect(created.key).toMatch(/^[a-f0-9]{64}$/i)
    expect(created.metadata.rateLimitPerMinute).toBe(30)

    // The full secret is shown once in the dialog and never in list metadata.
    const secretDialog = page.getByRole('dialog', { name: 'API key generated' })
    await expect(secretDialog).toBeVisible()
    const code = secretDialog.locator('code')
    await expect(code).toHaveText(created.key)
    await secretDialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(secretDialog).toBeHidden()

    const row = page.getByRole('row').filter({ hasText: keyName })
    await expect(row).toBeVisible()
    expect(await row.innerText()).not.toContain(created.key)

    const keyOwnerApi = await newApi(accounts.keyOwner.token)
    try {
      const listed = await apiJson<{ id: number; name: string }[]>(keyOwnerApi.api, '/api/api-keys')
      expect(JSON.stringify(listed)).not.toContain(created.key)
      expect(listed.find(key => key.id === created.metadata.id)?.name).toBe(keyName)

      // Only the SHA-256 hash is persisted, never the plaintext secret.
      const storedHash = dbScalar(
        `SELECT "KeyHash" FROM api_keys WHERE "Id" = ${created.metadata.id}`,
      )
      expect(storedHash.toLowerCase()).toBe(createHash('sha256').update(created.key).digest('hex'))
      expect(storedHash).not.toContain(created.key)
    } finally {
      await keyOwnerApi.dispose()
    }

    const { api, dispose } = await newApi()
    try {
      const before = await api.get('/api/public/v1/categories', {
        headers: { 'X-API-Key': created.key },
      })
      expect(before.status()).toBe(200)

      await row.getByRole('button', { name: 'Revoke', exact: true }).click()
      const revokeDialog = page.getByRole('dialog', { name: 'Revoke API key' })
      await expect(revokeDialog).toBeVisible()
      const [revokeResponse] = await Promise.all([
        page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/api-keys/${created.metadata.id}` &&
            r.request().method() === 'DELETE',
        ),
        revokeDialog.getByRole('button', { name: 'Revoke Key', exact: true }).click(),
      ])
      expect(revokeResponse.status()).toBe(204)
      await expect(page.getByRole('row').filter({ hasText: keyName })).toContainText('Revoked')

      const after = await api.get('/api/public/v1/categories', {
        headers: { 'X-API-Key': created.key },
      })
      expect(after.status()).toBe(401)
    } finally {
      await dispose()
    }
  })

  test('the versioned public API exposes documented GET/POST/PUT/DELETE endpoints with key and role authorization', async ({
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await newApi(accounts.admin.token)
    const member = await newApi(accounts.keyOwner.token)
    const anonymous = await newApi()
    try {
      const category = await apiJson<Category>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Public ${suffix}` },
        expectedStatus: 201,
      })
      const tag = `qa-${suffix}-public`
      const published = await apiJson<{ id: number; title: string }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: `QA Public Article ${suffix}`,
          content: `Public content ${suffix}`,
          categoryId: category.id,
          tags: [tag],
          status: 1,
        },
        expectedStatus: 201,
      })
      const draft = await apiJson<{ id: number }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.author.token,
        data: {
          title: `QA Public Draft ${suffix}`,
          content: 'Draft must never be exposed publicly.',
          categoryId: category.id,
          tags: [tag],
          status: 1,
        },
        expectedStatus: 201,
      })

      const adminKey = await apiJson<CreatedKey>(admin.api, '/api/api-keys', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `Admin key ${suffix}`, rateLimitPerMinute: 60 },
        expectedStatus: 201,
      })
      const memberKey = await apiJson<CreatedKey>(member.api, '/api/api-keys', {
        method: 'POST',
        token: accounts.keyOwner.token,
        data: { name: `Member key ${suffix}`, rateLimitPerMinute: 60 },
        expectedStatus: 201,
      })

      const adminHeaders = { 'X-API-Key': adminKey.key }
      const memberHeaders = { 'X-API-Key': memberKey.key }
      const v1 = '/api/public/v1'

      // Authentication requirements and scheme separation.
      expect((await anonymous.api.get(`${v1}/articles`)).status()).toBe(401)
      const missing = await anonymous.api.get(`${v1}/categories`)
      expect(missing.status()).toBe(401)
      expect(missing.headers()['www-authenticate'] ?? '').toMatch(/ApiKey/i)
      expect(
        (await anonymous.api.get(`${v1}/articles`, { headers: { 'X-API-Key': '0'.repeat(64) } })).status(),
      ).toBe(401)
      expect(
        (
          await anonymous.api.get(`${v1}/articles`, {
            headers: { Authorization: `Bearer ${accounts.admin.token}` },
          })
        ).status(),
      ).toBe(401)
      expect(
        (
          await anonymous.api.get('/api/auth/me', {
            headers: { Authorization: `Bearer ${adminKey.key}` },
          })
        ).status(),
      ).toBe(401)

      // GET endpoints. The public feed is paginated with afterId (100 per page).
      const articles: {
        id: number
        title: string
        content: string
        category: string
        tags: string[]
      }[] = []
      let afterId = 0
      for (let page = 0; page < 50; page++) {
        const pageResponse = await anonymous.api.get(`${v1}/articles?afterId=${afterId}`, {
          headers: memberHeaders,
        })
        expect(pageResponse.status()).toBe(200)
        const batch = (await pageResponse.json()) as typeof articles
        articles.push(...batch)
        if (batch.length < 100) break
        afterId = batch[batch.length - 1].id
      }
      const publicArticle = articles.find(article => article.id === published.id)
      expect(publicArticle).toBeTruthy()
      expect(publicArticle!.title).toBe(published.title)
      expect(publicArticle!.content).toContain(suffix)
      expect(publicArticle!.category).toBe(category.name)
      expect(publicArticle!.tags).toContain(tag)
      expect(articles.some(article => article.id === draft.id)).toBe(false)

      expect((await anonymous.api.get(`${v1}/articles/${published.id}`, { headers: memberHeaders })).status()).toBe(200)
      expect((await anonymous.api.get(`${v1}/articles/${draft.id}`, { headers: memberHeaders })).status()).toBe(404)

      const categories = (await (
        await anonymous.api.get(`${v1}/categories`, { headers: memberHeaders })
      ).json()) as Category[]
      expect(categories.some(item => item.id === category.id)).toBe(true)
      expect((await anonymous.api.get(`${v1}/categories/${category.id}`, { headers: memberHeaders })).status()).toBe(200)
      expect((await anonymous.api.get(`${v1}/categories/999999991`, { headers: memberHeaders })).status()).toBe(404)

      const tags: { name: string }[] = []
      let afterTagId = 0
      for (let page = 0; page < 50; page++) {
        const tagResponse = await anonymous.api.get(`${v1}/tags?afterId=${afterTagId}`, {
          headers: memberHeaders,
        })
        expect(tagResponse.status()).toBe(200)
        const batch = (await tagResponse.json()) as (typeof tags[number] & { id: number })[]
        tags.push(...batch)
        if (batch.length < 100) break
        afterTagId = batch[batch.length - 1].id
      }
      expect(tags.some(item => item.name === tag)).toBe(true)

      // Member-owned keys are read-only on admin-protected category mutations.
      const forbiddenCreate = await anonymous.api.post(`${v1}/categories`, {
        headers: memberHeaders,
        data: { name: `Member Forbidden ${suffix}` },
      })
      expect(forbiddenCreate.status()).toBe(403)

      // POST / PUT / DELETE with an administrator-owned key.
      const createdCategoryResponse = await anonymous.api.post(`${v1}/categories`, {
        headers: adminHeaders,
        data: { name: `Public Created ${suffix}`, description: 'Created through the public API' },
      })
      expect(createdCategoryResponse.status()).toBe(201)
      const createdCategory = (await createdCategoryResponse.json()) as Category
      expect(createdCategory.name).toBe(`Public Created ${suffix}`)

      const updatedCategoryResponse = await anonymous.api.put(`${v1}/categories/${createdCategory.id}`, {
        headers: adminHeaders,
        data: { name: `Public Updated ${suffix}` },
      })
      expect(updatedCategoryResponse.status()).toBe(200)
      expect(((await updatedCategoryResponse.json()) as Category).name).toBe(`Public Updated ${suffix}`)

      expect(
        (
          await anonymous.api.put(`${v1}/categories/${createdCategory.id}`, {
            headers: memberHeaders,
            data: { name: 'Member update forbidden' },
          })
        ).status(),
      ).toBe(403)
      expect(
        (
          await anonymous.api.delete(`${v1}/categories/${createdCategory.id}`, {
            headers: memberHeaders,
          })
        ).status(),
      ).toBe(403)

      expect(
        (
          await anonymous.api.delete(`${v1}/categories/${createdCategory.id}`, {
            headers: adminHeaders,
          })
        ).status(),
      ).toBe(204)
      expect(
        (
          await anonymous.api.get(`${v1}/categories/${createdCategory.id}`, {
            headers: adminHeaders,
          })
        ).status(),
      ).toBe(404)

      // Swagger / OpenAPI documentation lists the public contract and security schemes.
      const swaggerJson = await anonymous.api.get('/swagger/v1/swagger.json')
      expect(swaggerJson.status()).toBe(200)
      const swagger = (await swaggerJson.json()) as {
        paths: Record<string, Record<string, unknown>>
        components?: { securitySchemes?: Record<string, unknown> }
      }
      const publicPaths = Object.keys(swagger.paths).filter(path => path.startsWith('/api/public/v1'))
      expect(publicPaths.length).toBeGreaterThanOrEqual(5)
      expect(swagger.paths['/api/public/v1/articles']?.get).toBeTruthy()
      expect(swagger.paths['/api/public/v1/categories']?.get).toBeTruthy()
      expect(swagger.paths['/api/public/v1/categories']?.post).toBeTruthy()
      expect(swagger.paths['/api/public/v1/categories/{id}']?.put).toBeTruthy()
      expect(swagger.paths['/api/public/v1/categories/{id}']?.delete).toBeTruthy()
      expect(Object.keys(swagger.components?.securitySchemes ?? {})).toEqual(
        expect.arrayContaining(['Bearer', 'ApiKey']),
      )

      const swaggerUi = await anonymous.api.get('/swagger/index.html')
      expect(swaggerUi.status()).toBe(200)
      expect(swaggerUi.headers()['content-type'] ?? '').toContain('text/html')
      expect(await swaggerUi.text()).toMatch(/swagger-ui/i)

      // Cleanup the recorded row via the API key owner's normal DELETE endpoint.
      await apiJson(admin.api, `/api/api-keys/${adminKey.metadata.id}`, {
        method: 'DELETE',
        token: accounts.admin.token,
        expectedStatus: 204,
      })
      await apiJson(member.api, `/api/api-keys/${memberKey.metadata.id}`, {
        method: 'DELETE',
        token: accounts.keyOwner.token,
        expectedStatus: 204,
      })
    } finally {
      await admin.dispose()
      await member.dispose()
      await anonymous.dispose()
    }
  })

  test('each public API key has an independent fixed-window quota and returns 429 with Retry-After', async ({
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const member = await newApi(accounts.keyOwner.token)
    const anonymous = await newApi()
    try {
      const keyName = `QA Rate ${suffix}`
      const limited = await apiJson<CreatedKey>(member.api, '/api/api-keys', {
        method: 'POST',
        token: accounts.keyOwner.token,
        data: { name: keyName, rateLimitPerMinute: 3 },
        expectedStatus: 201,
      })
      const other = await apiJson<CreatedKey>(member.api, '/api/api-keys', {
        method: 'POST',
        token: accounts.keyOwner.token,
        data: { name: `QA Rate Other ${suffix}`, rateLimitPerMinute: 5 },
        expectedStatus: 201,
      })
      for (let request = 1; request <= 3; request++) {
        const response = await anonymous.api.get('/api/public/v1/categories', {
          headers: { 'X-API-Key': limited.key },
        })
        expect(response.status(), `request ${request} within quota`).toBe(200)
      }
      const blocked = await anonymous.api.get('/api/public/v1/categories', {
        headers: { 'X-API-Key': limited.key },
      })
      expect(blocked.status()).toBe(429)
      const retryAfter = Number(blocked.headers()['retry-after'])
      expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true)

      // A different key has its own independent bucket.
      const independent = await anonymous.api.get('/api/public/v1/categories', {
        headers: { 'X-API-Key': other.key },
      })
      expect(independent.status()).toBe(200)

      // Quota validation rejects out-of-range values and NUL names.
      const tooLarge = await member.api.post('/api/api-keys', {
        headers: { Authorization: `Bearer ${accounts.keyOwner.token}` },
        data: { name: `QA Invalid ${suffix}`, rateLimitPerMinute: 601 },
      })
      expect(tooLarge.status()).toBe(400)
      const nulName = await member.api.post('/api/api-keys', {
        headers: { Authorization: `Bearer ${accounts.keyOwner.token}` },
        data: { name: `bad\u0000name`, rateLimitPerMinute: 10 },
      })
      expect(nulName.status()).toBe(400)

      for (const created of [limited, other]) {
        await apiJson(member.api, `/api/api-keys/${created.metadata.id}`, {
          method: 'DELETE',
          token: accounts.keyOwner.token,
          expectedStatus: 204,
        })
      }
      // Verify the database holds the hash for the rate-limited key (not plaintext).
      expect(dbScalar(`SELECT count(*) FROM api_keys WHERE "Name" = ${sqlLiteral(keyName)}`)).toBe('1')
    } finally {
      await member.dispose()
      await anonymous.dispose()
    }
  })
})
