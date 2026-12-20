import { expect, test, apiJson, dbScalar, newApi, sqlLiteral } from './fixtures'

interface AdminUserDto {
  id: number
  username: string
  email: string
  role: number | string
  articleCount: number
  commentCount: number
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

test.describe('Administrator user management, roles and permissions', () => {
  test('an administrator creates, edits, re-roles and deletes a user, and a moderator moderates comments', async ({
    openAs,
    guest,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await openAs('admin')
    const page = admin.page
    await page.goto('/articles')
    const nav = page.getByRole('navigation', { name: 'Primary navigation' })
    await nav.getByRole('link', { name: 'User Management' }).click()
    await page.waitForURL('**/admin/users')
    await expect(page.getByRole('heading', { name: 'User Management' })).toBeVisible()

    // The administrator's own row cannot change its role or delete itself.
    const search = page.getByLabel('Search users')
    await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/users/admin'),
      search.fill(accounts.admin.username),
    ])
    const selfRow = page.getByRole('row').filter({ hasText: accounts.admin.username })
    await expect(selfRow).toBeVisible()
    await expect(page.getByLabel(`Role for ${accounts.admin.username}`)).toBeDisabled()
    await expect(page.getByRole('button', { name: `Delete ${accounts.admin.username}` })).toBeDisabled()

    // Client validation in the Create User dialog.
    await page.getByRole('button', { name: 'Create User' }).first().click()
    const createDialog = page.getByRole('dialog', { name: 'Create user' })
    await expect(createDialog).toBeVisible()
    const username = `qa_edited_${suffix}`
    const email = `${username}@qa.example.test`
    const password = `Managed#${suffix}Aa1`
    await createDialog.locator('#admin-user-username').fill('ab')
    await createDialog.locator('#admin-user-email').fill('not-an-email')
    await createDialog.locator('#admin-user-password').fill('short')
    await createDialog.getByRole('button', { name: 'Create User' }).click()
    await expect(createDialog.getByText('Username must be between 3 and 50 characters.')).toBeVisible()
    await createDialog.locator('#admin-user-username').fill(username)
    await createDialog.getByRole('button', { name: 'Create User' }).click()
    await expect(createDialog.getByText('Enter a valid email address.')).toBeVisible()
    await createDialog.locator('#admin-user-email').fill(email)
    await createDialog.getByRole('button', { name: 'Create User' }).click()
    await expect(createDialog.getByText('Password must be between 12 and 100 characters.')).toBeVisible()
    await createDialog.locator('#admin-user-password').fill(password)

    const [createResponse] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/users' && r.request().method() === 'POST',
      ),
      createDialog.getByRole('button', { name: 'Create User' }).click(),
    ])
    expect(createResponse.status()).toBe(201)
    const created = (await createResponse.json()) as AdminUserDto
    expect(created.username).toBe(username)
    expect(created.email).toBe(email)
    await expect(createDialog).toBeHidden()
    await expect(page.getByText(new RegExp(`User @${username} created`))).toBeVisible()

    // Search narrows the table to the newly created account.
    await Promise.all([
      page.waitForResponse(r => {
        const url = new URL(r.url())
        return url.pathname === '/api/users/admin' && url.searchParams.get('query') === username
      }),
      search.fill(username),
    ])
    const row = page.getByRole('row').filter({ hasText: username })
    await expect(row).toBeVisible()

    // Login before the role change so we can verify the old token is invalidated.
    const tempApi = await newApi()
    const oldLogin = await tempApi.api.post('/api/auth/login', {
      data: { email, password },
    })
    expect(oldLogin.status()).toBe(200)
    const oldToken = ((await oldLogin.json()) as { token: string }).token
    const oldMe = await tempApi.api.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${oldToken}` },
    })
    expect(oldMe.status()).toBe(200)

    // Edit username and email through the dialog.
    const renamed = `qa_mod_${suffix}`
    const renamedEmail = `${renamed}@qa.example.test`
    await row.getByRole('button', { name: `Edit ${username}` }).click()
    const editDialog = page.getByRole('dialog', { name: 'Edit user' })
    await expect(editDialog).toBeVisible()
    await editDialog.locator('#admin-edit-username').fill(renamed)
    await editDialog.locator('#admin-edit-email').fill(renamedEmail)
    const [editResponse] = await Promise.all([
      page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/users/${created.id}` &&
          r.request().method() === 'PUT',
      ),
      editDialog.getByRole('button', { name: 'Save changes' }).click(),
    ])
    expect(editResponse.status()).toBe(200)
    await expect(editDialog).toBeHidden()
    await expect(page.getByText(`User @${renamed} updated.`)).toBeVisible()
    const renamedRow = page.getByRole('row').filter({ hasText: renamed })
    await expect(renamedRow).toContainText(renamedEmail)

    // Change the role to Moderator via the row select.
    const roleSelect = page.getByLabel(`Role for ${renamed}`)
    const [roleResponse] = await Promise.all([
      page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/users/${created.id}/role` &&
          r.request().method() === 'PATCH',
      ),
      roleSelect.selectOption('Moderator'),
    ])
    expect(roleResponse.status()).toBe(200)
    await expect(page.getByText(/Role updated\. The user must sign in again/)).toBeVisible()
    await expect(roleSelect).toHaveValue('Moderator')

    // Existing token from before the role change is rejected; a fresh login carries Moderator.
    const staleMe = await tempApi.api.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${oldToken}` },
    })
    expect(staleMe.status()).toBe(401)
    const newLogin = await tempApi.api.post('/api/auth/login', {
      data: { email: renamedEmail, password },
    })
    expect(newLogin.status()).toBe(200)
    const moderatorToken = ((await newLogin.json()) as { token: string }).token
    const tokenMe = await apiJson<{ role: number | string }>(tempApi.api, '/api/auth/me', {
      token: moderatorToken,
    })
    expect([2, '2', 'Moderator']).toContain(tokenMe.role)
    const adminListAsMod = await tempApi.api.get('/api/users/admin', {
      headers: { Authorization: `Bearer ${moderatorToken}` },
    })
    expect(adminListAsMod.status()).toBe(403)

    // Prepare a published article with an admin-authored comment for moderation.
    const category = await apiJson<{ id: number }>(tempApi.api, '/api/categories', {
      method: 'POST',
      token: accounts.admin.token,
      data: { name: `QA Admin ${suffix}` },
      expectedStatus: 201,
    })
    const article = await apiJson<{ id: number }>(tempApi.api, '/api/articles', {
      method: 'POST',
      token: accounts.admin.token,
      data: {
        title: `QA Moderation ${suffix}`,
        content: 'Moderation fixture body.',
        categoryId: category.id,
        status: 1,
      },
      expectedStatus: 201,
    })
    const adminComment = `Admin comment ${suffix}`
    const createdComment = await apiJson<{ id: number }>(
      tempApi.api,
      `/api/articles/${article.id}/comments`,
      {
        method: 'POST',
        token: accounts.admin.token,
        data: { content: adminComment },
        expectedStatus: 201,
      },
    )
    const moderatorDraft = await apiJson<{ id: number }>(tempApi.api, '/api/articles', {
      method: 'POST',
      token: moderatorToken,
      data: {
        title: `QA Moderator Draft ${suffix}`,
        content: 'Draft owned by the moderator-to-be.',
        categoryId: category.id,
      },
      expectedStatus: 201,
    })
    await apiJson(tempApi.api, `/api/articles/${article.id}/comments`, {
      method: 'POST',
      token: moderatorToken,
      data: { content: `Own moderator comment ${suffix}` },
      expectedStatus: 201,
    })

    // Moderator UI: no User Management nav, admin route redirects, but comment delete is available.
    const modBrowser = await guest()
    await modBrowser.page.goto('/login')
    await modBrowser.page.locator('#login-email').fill(renamedEmail)
    await modBrowser.page.locator('#login-password').fill(password)
    await Promise.all([
      modBrowser.page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/login'),
      modBrowser.page.getByRole('button', { name: 'Sign in' }).click(),
    ])
    await modBrowser.page.waitForURL('**/articles')
    const modNav = modBrowser.page.getByRole('navigation', { name: 'Primary navigation' })
    await expect(modNav.getByRole('link', { name: 'User Management' })).toHaveCount(0)
    await modBrowser.page.goto('/admin/users')
    await modBrowser.page.waitForURL('**/articles')
    await expect(modBrowser.page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()

    await modBrowser.page.goto(`/articles/${article.id}`)
    const modPanel = modBrowser.page
      .getByRole('complementary', { name: 'Live Discussion' })
      .filter({ visible: true })
      .first()
    const othersComment = modPanel.getByRole('listitem').filter({ hasText: adminComment })
    await expect(othersComment).toBeVisible()
    await expect(othersComment.getByRole('button', { name: 'Edit comment' })).toHaveCount(0)
    await expect(othersComment.getByRole('button', { name: 'Delete comment' })).toBeVisible()
    const ownRow = modPanel
      .getByRole('listitem')
      .filter({ hasText: `Own moderator comment ${suffix}` })
    await expect(ownRow.getByRole('button', { name: 'Edit comment' })).toBeVisible()
    const [modDelete] = await Promise.all([
      modBrowser.page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/comments/${createdComment.id}` &&
          r.request().method() === 'DELETE',
      ),
      othersComment.getByRole('button', { name: 'Delete comment' }).click(),
    ])
    expect(modDelete.status()).toBe(204)
    await expect(modPanel.getByText(adminComment, { exact: true })).toHaveCount(0)

    // The moderator's own draft is visible in the admin table's content counts after a refresh.
    await page.reload()
    await page.getByLabel('Search users').fill(renamed)
    const refreshedRow = page.getByRole('row').filter({ hasText: renamed })
    await expect(refreshedRow).toBeVisible()
    await expect(refreshedRow).toContainText('1 articles')

    // Delete the moderator through the UI confirmation dialog; owned content is cleaned up.
    await refreshedRow.getByRole('button', { name: `Delete ${renamed}` }).click()
    const deleteDialog = page.getByRole('dialog', { name: 'Delete user' })
    await expect(deleteDialog).toBeVisible()
    await expect(deleteDialog).toContainText(`@${renamed}`)
    await expect(deleteDialog).toContainText('1 articles')
    const [deleteResponse] = await Promise.all([
      page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/users/${created.id}` &&
          r.request().method() === 'DELETE',
      ),
      deleteDialog.getByRole('button', { name: 'Delete User' }).click(),
    ])
    expect(deleteResponse.status()).toBe(204)
    await expect(deleteDialog).toBeHidden()
    await expect(page.getByText(`User @${renamed} deleted.`)).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: renamed })).toHaveCount(0)

    expect(dbScalar(`SELECT count(*) FROM users WHERE "Id" = ${created.id}`)).toBe('0')
    expect(
      dbScalar(`SELECT count(*) FROM articles WHERE "Id" = ${moderatorDraft.id}`),
    ).toBe('0')
    expect(
      dbScalar(`SELECT count(*) FROM comments WHERE "AuthorId" = ${created.id}`),
    ).toBe('0')
    const deletedMe = await tempApi.api.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${moderatorToken}` },
    })
    expect(deletedMe.status()).toBe(401)
    const deletedLogin = await tempApi.api.post('/api/auth/login', {
      data: { email: renamedEmail, password },
    })
    expect(deletedLogin.status()).toBe(401)
    // The fixture article itself remains after its commenter was deleted.
    expect(
      dbScalar(`SELECT count(*) FROM articles WHERE "Id" = ${article.id}`),
    ).toBe('1')

    await tempApi.dispose()
  })

  test('members and guests cannot use user-management pages or APIs, and server validation protects admin endpoints', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const reader = await openAs('reader')
    const readerPage = reader.page
    await readerPage.goto('/articles')
    const readerNav = readerPage.getByRole('navigation', { name: 'Primary navigation' })
    await expect(readerNav.getByRole('link', { name: 'User Management' })).toHaveCount(0)
    await readerPage.goto('/admin/users')
    await readerPage.waitForURL('**/articles')
    await expect(readerPage.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()

    const member = await newApi(accounts.reader.token)
    const admin = await newApi(accounts.admin.token)
    const anonymous = await newApi()
    try {
      expect((await anonymous.api.get('/api/users/admin')).status()).toBe(401)
      expect((await anonymous.api.post('/api/users', { data: {} })).status()).toBe(401)
      expect(
        (
          await member.api.get('/api/users/admin', {
            headers: { Authorization: `Bearer ${accounts.reader.token}` },
          })
        ).status(),
      ).toBe(403)
      expect(
        (
          await member.api.post('/api/users', {
            headers: { Authorization: `Bearer ${accounts.reader.token}` },
            data: {
              username: `qa_denied_${suffix}`,
              email: `qa_denied_${suffix}@qa.example.test`,
              password: `Denied#${suffix}Aa1`,
              role: 3,
            },
          })
        ).status(),
      ).toBe(403)
      expect(
        (
          await member.api.put(`/api/users/${accounts.peer.id}`, {
            headers: { Authorization: `Bearer ${accounts.reader.token}` },
            data: { username: 'hijacked', email: 'hijacked@qa.example.test' },
          })
        ).status(),
      ).toBe(403)
      expect(
        (
          await member.api.delete(`/api/users/${accounts.peer.id}`, {
            headers: { Authorization: `Bearer ${accounts.reader.token}` },
          })
        ).status(),
      ).toBe(403)

      // Server-side validation on admin endpoints.
      const adminHeaders = { Authorization: `Bearer ${accounts.admin.token}` }
      const invalidPayloads = [
        { username: 'ab', email: `bad${suffix}@qa.example.test`, password: `Valid#${suffix}Aa1`, role: 1 },
        { username: `qa_bad_${suffix}`, email: 'not-an-email', password: `Valid#${suffix}Aa1`, role: 1 },
        { username: `qa_bad_${suffix}`, email: `qa_bad_${suffix}@qa.example.test`, password: 'short', role: 1 },
        { username: `qa_bad_${suffix}`, email: `qa_bad_${suffix}@qa.example.test`, password: `Valid#${suffix}Aa1`, role: 99 },
        { username: `bad\u0000name_${suffix}`, email: `qa_bad_${suffix}@qa.example.test`, password: `Valid#${suffix}Aa1`, role: 1 },
      ]
      for (const payload of invalidPayloads) {
        const response = await admin.api.post('/api/users', { headers: adminHeaders, data: payload })
        expect(response.status()).toBe(400)
      }

      const duplicateEmail = await admin.api.post('/api/users', {
        headers: adminHeaders,
        data: {
          username: `qa_dup_${suffix}`,
          email: accounts.admin.email,
          password: `Valid#${suffix}Aa1`,
          role: 1,
        },
      })
      expect(duplicateEmail.status()).toBe(409)
      const duplicateUsername = await admin.api.post('/api/users', {
        headers: adminHeaders,
        data: {
          username: accounts.admin.username,
          email: `qa_dup_${suffix}@qa.example.test`,
          password: `Valid#${suffix}Aa1`,
          role: 1,
        },
      })
      expect(duplicateUsername.status()).toBe(409)

      // Listing supports search, role filters and bounded pagination.
      const filtered = await apiJson<{ items: AdminUserDto[]; totalCount: number; pageSize: number }>(
        admin.api,
        `/api/users/admin?query=${encodeURIComponent(accounts.admin.username)}&role=3&page=1&pageSize=999`,
        { token: accounts.admin.token },
      )
      expect(filtered.totalCount).toBeGreaterThanOrEqual(1)
      expect(filtered.pageSize).toBe(50)
      expect(filtered.items.every(user => user.role === 3 || user.role === '3' || user.role === 'Admin')).toBe(
        true,
      )
      expect(filtered.items.some(user => user.username === accounts.admin.username)).toBe(true)
      expect((await admin.api.get('/api/users/admin?role=99', { headers: adminHeaders })).status()).toBe(400)

      // Editing and deleting unknown users, and self-protection rules.
      const missingUpdate = await admin.api.put('/api/users/2147483', {
        headers: adminHeaders,
        data: { username: `qa_missing_${suffix}`, email: `qa_missing_${suffix}@qa.example.test` },
      })
      expect(missingUpdate.status()).toBe(404)
      const missingDelete = await admin.api.delete('/api/users/2147483', { headers: adminHeaders })
      expect(missingDelete.status()).toBe(404)
      const nullUpdate = await admin.api.put(`/api/users/${accounts.reader.id}`, {
        headers: adminHeaders,
        data: { username: 'bad\u0000name', email: accounts.reader.email },
      })
      expect(nullUpdate.status()).toBe(400)
      const duplicateUpdate = await admin.api.put(`/api/users/${accounts.reader.id}`, {
        headers: adminHeaders,
        data: { username: accounts.admin.username, email: accounts.reader.email },
      })
      expect(duplicateUpdate.status()).toBe(409)

      const selfRole = await admin.api.patch(`/api/users/${accounts.admin.id}/role`, {
        headers: adminHeaders,
        data: { role: 1 },
      })
      expect(selfRole.status()).toBe(400)
      const selfDelete = await admin.api.delete(`/api/users/${accounts.admin.id}`, {
        headers: adminHeaders,
      })
      expect(selfDelete.status()).toBe(400)
      expect(
        dbScalar(`SELECT count(*) FROM users WHERE "Email" = ${sqlLiteral(accounts.reader.email)}`),
      ).toBe('1')
    } finally {
      await member.dispose()
      await admin.dispose()
      await anonymous.dispose()
    }
  })
})
