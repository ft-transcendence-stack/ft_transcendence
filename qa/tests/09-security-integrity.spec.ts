import { expect, test, apiJson, authRequest, dbScalar, newApi, sqlLiteral } from './fixtures'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

test.describe('Security, validation, integrity and concurrent multi-user actions', () => {
  test('passwords are salted and hashed in the database, never stored in plaintext', async ({
    accounts,
  }) => {
    const ownerHash = dbScalar(
      `SELECT "PasswordHash" FROM users WHERE "Username" = ${sqlLiteral(accounts.keyOwner.username)}`,
    )
    const readerHash = dbScalar(
      `SELECT "PasswordHash" FROM users WHERE "Username" = ${sqlLiteral(accounts.reader.username)}`,
    )
    const pattern = /^600000\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/
    expect(ownerHash).toMatch(pattern)
    expect(readerHash).toMatch(pattern)
    // Same fixture password, different random salts produce different hashes.
    expect(ownerHash).not.toBe(readerHash)
    expect(ownerHash).not.toContain(accounts.keyOwner.password)
    expect(readerHash).not.toContain(accounts.reader.password)
    expect(ownerHash.split('.')[1]).not.toBe(readerHash.split('.')[1])
  })

  test('registration and login reject malformed input on the server without 500 responses', async () => {
    const { api, dispose } = await newApi()
    try {
      const suffix = uniqueSuffix()
      const base = {
        username: `qa_valid_${suffix}`,
        email: `qa_valid_${suffix}@qa.example.test`,
        password: 'ValidPassphrase#2026',
      }
      const cases: { path: string; data: Record<string, unknown>; expected: number }[] = [
        { path: '/api/auth/register', data: { ...base, username: 'ab' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, email: 'not-an-email' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, email: 'user@localhost' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, password: 'short' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, password: '            ' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, username: 'bad\u0000name' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, email: 'bad\u0000@qa.example.test' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, password: 'ValidPass\u0000word#2026' }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, username: 'a'.repeat(51) }, expected: 400 },
        { path: '/api/auth/register', data: { ...base, email: 'a'.repeat(250) + '@qa.example.test' }, expected: 400 },
        { path: '/api/auth/register', data: { username: base.username, email: base.email }, expected: 400 },
        { path: '/api/auth/login', data: { email: 'not-an-email', password: 'whatever' }, expected: 400 },
        { path: '/api/auth/login', data: { email: 'missing@qa.example.test' }, expected: 400 },
        { path: '/api/auth/login', data: { email: 'bad\u0000@qa.example.test', password: 'x' }, expected: 400 },
      ]
      for (const item of cases) {
        await authRequest(api, item.path, item.data, item.expected)
      }

      // Duplicate email or username is a 409, using unique suffixes for each attempt.
      const first = { ...base, username: `qa_dup_a_${suffix}`, email: `qa_dup_a_${suffix}@qa.example.test` }
      await authRequest(api, '/api/auth/register', first, 201)
      await authRequest(
        api,
        '/api/auth/register',
        { ...first, username: `qa_dup_b_${suffix}` },
        409,
      )
      await authRequest(
        api,
        '/api/auth/register',
        { ...first, email: `qa_dup_b_${suffix}@qa.example.test` },
        409,
      )
      // Wrong password is rejected with the generic message (no account enumeration).
      const wrong = await api.post('/api/auth/login', {
        data: { email: first.email, password: 'WrongPassword#2026' },
      })
      expect(wrong.status()).toBe(401)
      expect((await wrong.json()).detail).toBe('Invalid email or password.')
    } finally {
      await dispose()
    }
  })

  test('tampered tokens are rejected and security headers / HTTPS-only exposure are in place', async ({
    accounts,
  }) => {
    const { api, dispose } = await newApi()
    try {
      const tampered = `${accounts.admin.token.slice(0, -2)}xx`
      expect(
        (await api.get('/api/auth/me', { headers: { Authorization: `Bearer ${tampered}` } })).status(),
      ).toBe(401)
      expect(
        (await api.get('/api/auth/me', { headers: { Authorization: 'Bearer not.a.token' } })).status(),
      ).toBe(401)
      expect(
        (
          await api.get('/api/auth/me', {
            headers: { Authorization: 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.' },
          })
        ).status(),
      ).toBe(401)

      const home = await api.get('/')
      expect(home.status()).toBe(200)
      expect(home.headers()['x-content-type-options']).toBe('nosniff')
      expect(home.headers()['x-frame-options']).toBe('DENY')
      expect(home.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin')
      expect(home.headers()['permissions-policy']).toContain('camera=()')
      expect(home.headers()['server'] ?? '').not.toMatch(/nginx\/\d/i)

      const apiResponse = await api.get('/api/health')
      expect(apiResponse.status()).toBe(200)
      expect(apiResponse.headers()['x-content-type-options']).toBe('nosniff')
      expect(JSON.stringify(apiResponse.headers())).not.toContain('nginx/')

      // Plain HTTP is not served; the only public entrypoint is TLS through the proxy.
      await expect(fetch('http://localhost/', { signal: AbortSignal.timeout(3000) })).rejects.toBeTruthy()
    } finally {
      await dispose()
    }
  })

  test('authorization matrix blocks anonymous and member access, IDOR attempts and protects admin APIs', async ({
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await newApi(accounts.admin.token)
    const author = await newApi(accounts.author.token)
    const reader = await newApi(accounts.reader.token)
    const keyOwner = await newApi(accounts.keyOwner.token)
    const anonymous = await newApi()
    try {
      const adminAuth = { Authorization: `Bearer ${accounts.admin.token}` }
      const authorAuth = { Authorization: `Bearer ${accounts.author.token}` }
      const readerAuth = { Authorization: `Bearer ${accounts.reader.token}` }

      const category = await apiJson<{ id: number }>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Security ${suffix}` },
        expectedStatus: 201,
      })
      const published = await apiJson<{ id: number }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: `QA Security Published ${suffix}`,
          content: 'Security fixture body.',
          categoryId: category.id,
          status: 1,
        },
        expectedStatus: 201,
      })
      const draft = await apiJson<{ id: number; status: number }>(author.api, '/api/articles', {
        method: 'POST',
        token: accounts.author.token,
        data: {
          title: `QA Security Draft ${suffix}`,
          content: 'Private draft body.',
          categoryId: category.id,
          status: 1,
        },
        expectedStatus: 201,
      })
      expect(draft.status).toBe(0)

      // Anonymous requests to protected APIs.
      const anonymousChecks: [string, string, unknown?][] = [
        ['GET', '/api/auth/me'],
        ['PUT', '/api/users/me', { username: 'x' }],
        ['GET', '/api/users'],
        ['GET', '/api/users/admin'],
        ['POST', '/api/users', { username: 'x', email: 'x@y.z', password: 'ValidPass#2026' }],
        ['DELETE', `/api/users/${accounts.reader.id}`],
        ['POST', '/api/articles', { title: 'abc', content: 'abc', category: 'test' }],
        ['PATCH', `/api/articles/${published.id}/status`, { status: 0 }],
        ['DELETE', `/api/articles/${published.id}`],
        ['GET', '/api/friends'],
        ['POST', `/api/friends/requests/${accounts.reader.id}`],
        ['GET', '/api/chat/conversations'],
        ['POST', `/api/chat/messages/${accounts.reader.id}`, { content: 'hi' }],
        ['GET', '/api/notifications'],
        ['GET', '/api/api-keys'],
        ['GET', '/api/data/articles/export?format=json'],
        ['POST', '/api/data/articles/import'],
      ]
      for (const [method, path, data] of anonymousChecks) {
        const response = await anonymous.api.fetch(path, { method, data })
        expect(response.status(), `${method} ${path} must require authentication`).toBe(401)
      }
      expect((await anonymous.api.get(`/api/articles/${draft.id}`)).status()).toBe(403)
      expect((await anonymous.api.get('/api/articles/search')).status()).toBe(200)
      expect((await anonymous.api.get('/api/categories')).status()).toBe(200)
      expect((await anonymous.api.get('/api/tags')).status()).toBe(200)

      // Member role is forbidden from administrator endpoints.
      const memberChecks: [string, string, unknown?][] = [
        ['POST', '/api/categories', { name: `Denied ${suffix}` }],
        ['PUT', `/api/categories/${category.id}`, { name: 'Denied update' }],
        ['DELETE', `/api/categories/${category.id}`],
        ['PATCH', `/api/articles/${published.id}/status`, { status: 0 }],
        ['DELETE', `/api/articles/${published.id}`],
        ['GET', '/api/users/admin'],
        ['POST', '/api/users', { username: 'denieduser', email: 'denied@qa.example.test', password: 'ValidPass#2026' }],
        ['PUT', `/api/users/${accounts.author.id}`, { username: 'denied', email: 'denied@qa.example.test' }],
        ['PATCH', `/api/users/${accounts.author.id}/role`, { role: 3 }],
        ['DELETE', `/api/users/${accounts.author.id}`],
        ['GET', '/api/data/articles/export?format=json'],
      ]
      for (const [method, path, data] of memberChecks) {
        const response = await reader.api.fetch(path, { method, data, headers: readerAuth })
        expect(response.status(), `${method} ${path} must be forbidden for members`).toBe(403)
      }
      const memberImport = await reader.api.post('/api/data/articles/import', {
        headers: readerAuth,
        multipart: {
          file: { name: 'articles.json', mimeType: 'application/json', buffer: Buffer.from('[]') },
        },
      })
      expect(memberImport.status()).toBe(403)

      // Draft isolation and ownership checks.
      expect((await reader.api.get(`/api/articles/${draft.id}`, { headers: readerAuth })).status()).toBe(403)
      const forbiddenUpdate = await reader.api.put(`/api/articles/${draft.id}`, {
        headers: readerAuth,
        data: { title: 'Hijacked draft title', content: 'Hijacked', categoryId: category.id },
      })
      expect(forbiddenUpdate.status()).toBe(403)
      const forbiddenUpload = await reader.api.post(`/api/articles/${draft.id}/attachments`, {
        headers: readerAuth,
        multipart: { file: { name: 'tiny.png', mimeType: 'image/png', buffer: PNG_1X1 } },
      })
      expect(forbiddenUpload.status()).toBe(403)
      expect((await reader.api.get(`/api/articles/${draft.id}/attachments`, { headers: readerAuth })).status()).toBe(403)
      const ownUpdate = await author.api.put(`/api/articles/${draft.id}`, {
        headers: authorAuth,
        data: {
          title: `QA Security Draft ${suffix}`,
          content: 'Private draft body updated by its author.',
          categoryId: category.id,
        },
      })
      expect(ownUpdate.status()).toBe(200)
      expect((await admin.api.get(`/api/articles/${draft.id}`, { headers: adminAuth })).status()).toBe(200)

      // Comment ownership: only the author or an administrator can edit/delete.
      const ownComment = await apiJson<{ id: number }>(
        reader.api,
        `/api/articles/${published.id}/comments`,
        {
          method: 'POST',
          token: accounts.reader.token,
          data: { content: `Reader comment ${suffix}` },
          expectedStatus: 201,
        },
      )
      expect(
        (
          await author.api.put(`/api/comments/${ownComment.id}`, {
            headers: authorAuth,
            data: { content: 'Edited by someone else' },
          })
        ).status(),
      ).toBe(403)
      expect(
        (await author.api.delete(`/api/comments/${ownComment.id}`, { headers: authorAuth })).status(),
      ).toBe(403)
      expect(
        (
          await reader.api.put(`/api/comments/${ownComment.id}`, {
            headers: readerAuth,
            data: { content: `Reader comment edited ${suffix}` },
          })
        ).status(),
      ).toBe(200)
      expect(
        (await reader.api.delete(`/api/comments/${ownComment.id}`, { headers: readerAuth })).status(),
      ).toBe(204)

      // API keys belong to their owner.
      const ownerKey = await apiJson<{ metadata: { id: number }; key: string }>(
        keyOwner.api,
        '/api/api-keys',
        {
          method: 'POST',
          token: accounts.keyOwner.token,
          data: { name: `QA Ownership ${suffix}`, rateLimitPerMinute: 30 },
          expectedStatus: 201,
        },
      )
      expect(
        (await reader.api.delete(`/api/api-keys/${ownerKey.metadata.id}`, { headers: readerAuth })).status(),
      ).toBe(404)
      expect(
        (
          await anonymous.api.get('/api/public/v1/categories', {
            headers: { 'X-API-Key': ownerKey.key },
          })
        ).status(),
      ).toBe(200)
      expect(
        (await keyOwner.api.delete(`/api/api-keys/${ownerKey.metadata.id}`, { headers: authorAuth })).status(),
      ).toBe(404)
      expect(
        (
          await keyOwner.api.delete(`/api/api-keys/${ownerKey.metadata.id}`, {
            headers: { Authorization: `Bearer ${accounts.keyOwner.token}` },
          })
        ).status(),
      ).toBe(204)

      // Friends and chat reject self-targeting and unknown users.
      expect(
        (
          await reader.api.post(`/api/friends/requests/${accounts.reader.id}`, {
            headers: readerAuth,
          })
        ).status(),
      ).toBe(400)
      expect(
        (
          await reader.api.post('/api/friends/requests/2147483', {
            headers: readerAuth,
          })
        ).status(),
      ).toBe(404)
      expect(
        (
          await reader.api.post(`/api/chat/messages/${accounts.reader.id}`, {
            headers: readerAuth,
            data: { content: 'talking to myself' },
          })
        ).status(),
      ).toBe(400)
      expect(
        (
          await reader.api.post('/api/chat/messages/2147483', {
            headers: readerAuth,
            data: { content: 'nobody home' },
          })
        ).status(),
      ).toBe(404)
    } finally {
      await admin.dispose()
      await author.dispose()
      await reader.dispose()
      await keyOwner.dispose()
      await anonymous.dispose()
    }
  })

  test('NUL bytes and invalid text are rejected with 400 instead of crashing PostgreSQL', async ({
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await newApi(accounts.admin.token)
    const author = await newApi(accounts.author.token)
    const reader = await newApi(accounts.reader.token)
    try {
      const adminAuth = { Authorization: `Bearer ${accounts.admin.token}` }
      const authorAuth = { Authorization: `Bearer ${accounts.author.token}` }
      const readerAuth = { Authorization: `Bearer ${accounts.reader.token}` }

      const category = await apiJson<{ id: number }>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Nul ${suffix}` },
        expectedStatus: 201,
      })
      const published = await apiJson<{ id: number }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: `QA Nul Article ${suffix}`,
          content: 'Nul validation fixture.',
          categoryId: category.id,
          status: 1,
        },
        expectedStatus: 201,
      })

      const comment = await author.api.post(`/api/articles/${published.id}/comments`, {
        headers: authorAuth,
        data: { content: 'bad\u0000comment' },
      })
      expect(comment.status()).toBe(400)
      const chat = await author.api.post(`/api/chat/messages/${accounts.reader.id}`, {
        headers: authorAuth,
        data: { content: 'bad\u0000message' },
      })
      expect(chat.status()).toBe(400)
      const article = await author.api.post('/api/articles', {
        headers: authorAuth,
        data: {
          title: 'bad\u0000title',
          content: 'body',
          categoryId: category.id,
        },
      })
      expect(article.status()).toBe(400)
      const search = await reader.api.get('/api/articles/search?query=bad%00query', {
        headers: readerAuth,
      })
      expect(search.status()).toBe(400)
      const apiKey = await reader.api.post('/api/api-keys', {
        headers: readerAuth,
        data: { name: 'bad\u0000key', rateLimitPerMinute: 30 },
      })
      expect(apiKey.status()).toBe(400)
      const cat = await admin.api.post('/api/categories', {
        headers: adminAuth,
        data: { name: 'bad\u0000category' },
      })
      expect(cat.status()).toBe(400)
      const profile = await reader.api.put('/api/users/me', {
        headers: readerAuth,
        data: { username: 'bad\u0000name' },
      })
      expect(profile.status()).toBe(400)

      // The API remains healthy after the malformed requests.
      expect((await admin.api.get('/api/health/ready', { headers: adminAuth })).status()).toBe(200)
    } finally {
      await admin.dispose()
      await author.dispose()
      await reader.dispose()
    }
  })

  test('concurrent comments from multiple users are all persisted without lost updates', async ({
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await newApi(accounts.admin.token)
    const author = await newApi(accounts.author.token)
    const reader = await newApi(accounts.reader.token)
    try {
      const category = await apiJson<{ id: number }>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Concurrency ${suffix}` },
        expectedStatus: 201,
      })
      const article = await apiJson<{ id: number }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: `QA Concurrent Comments ${suffix}`,
          content: 'Concurrent write fixture.',
          categoryId: category.id,
          status: 1,
        },
        expectedStatus: 201,
      })

      const expectedContents: string[] = []
      const sends: Promise<number>[] = []
      for (let index = 0; index < 5; index++) {
        const authorContent = `Author concurrent ${suffix} #${index}`
        const readerContent = `Reader concurrent ${suffix} #${index}`
        expectedContents.push(authorContent, readerContent)
        sends.push(
          author.api
            .post(`/api/articles/${article.id}/comments`, {
              headers: { Authorization: `Bearer ${accounts.author.token}` },
              data: { content: authorContent },
            })
            .then(response => response.status()),
        )
        sends.push(
          reader.api
            .post(`/api/articles/${article.id}/comments`, {
              headers: { Authorization: `Bearer ${accounts.reader.token}` },
              data: { content: readerContent },
            })
            .then(response => response.status()),
        )
      }
      const statuses = await Promise.all(sends)
      expect(statuses).toEqual(Array(10).fill(201))

      const stored = await apiJson<{ content: string }[]>(
        admin.api,
        `/api/articles/${article.id}/comments`,
      )
      const contents = stored.map(comment => comment.content)
      for (const expected of expectedContents) expect(contents).toContain(expected)
      expect(Number(dbScalar(`SELECT count(*) FROM comments WHERE "ArticleId" = ${article.id}`))).toBe(10)

      // Author deletion of the fixture article cascades its comments cleanly.
      expect(
        (await admin.api.delete(`/api/articles/${article.id}`, {
          headers: { Authorization: `Bearer ${accounts.admin.token}` },
        })).status(),
      ).toBe(204)
      expect(Number(dbScalar(`SELECT count(*) FROM comments WHERE "ArticleId" = ${article.id}`))).toBe(0)
    } finally {
      await admin.dispose()
      await author.dispose()
      await reader.dispose()
    }
  })
})
