import { expect, test, newApi } from './fixtures'

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test.describe('Standard user management: profile, avatar and validation', () => {
  test('profile edits validate, persist after reload, and reject duplicate or malformed server input', async ({
    openAs,
    accounts,
  }) => {
    const account = accounts.keyOwner
    const { page } = await openAs('keyOwner')
    await page.goto('/profile')
    await expect(page.getByRole('heading', { name: 'Profile Settings' })).toBeVisible()
    await expect(
      page.getByRole('status', { name: 'Live presence' }).getByText('Online', { exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('main').getByText(account.email)).toBeVisible()

    const usernameInput = page.getByLabel('Username', { exact: true })
    const save = page.getByRole('button', { name: 'Save changes' })
    await expect(usernameInput).toHaveValue(account.username)

    await usernameInput.fill('ab')
    await save.click()
    await expect(page.getByText('Username must be at least 3 characters long.')).toBeVisible()

    const renamed = `${account.username}_x`
    await usernameInput.fill(renamed)
    const [saved] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/users/me' && r.request().method() === 'PUT',
      ),
      save.click(),
    ])
    expect(saved.status()).toBe(200)
    await expect(page.getByText('Profile changes saved.')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Username', { exact: true })).toHaveValue(renamed)
    await expect(
      page.getByRole('button', { name: `User menu for ${renamed}` }).filter({ visible: true }),
    ).toBeVisible()

    // Restore the fixture username so later suites keep the published name.
    await page.getByLabel('Username', { exact: true }).fill(account.username)
    const [restored] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/users/me' && r.request().method() === 'PUT',
      ),
      page.getByRole('button', { name: 'Save changes' }).click(),
    ])
    expect(restored.status()).toBe(200)
    await page.reload()
    await expect(page.getByLabel('Username', { exact: true })).toHaveValue(account.username)

    // Server-side validation mirrors and strengthens the client checks.
    const { api, dispose } = await newApi(account.token)
    try {
      const short = await api.put('/api/users/me', { data: { username: 'ab' } })
      expect(short.status()).toBe(400)
      const nul = await api.put('/api/users/me', { data: { username: 'bad\u0000name' } })
      expect(nul.status()).toBe(400)
      expect((await nul.json()).detail).toMatch(/invalid characters/i)
      const duplicate = await api.put('/api/users/me', { data: { username: accounts.admin.username } })
      expect(duplicate.status()).toBe(409)
      const badAvatar = await api.put('/api/users/me', {
        data: { avatarUrl: 'javascript:alert(1)' },
      })
      expect(badAvatar.status()).toBe(400)
    } finally {
      await dispose()
    }
  })

  test('avatar upload validates client and server side, replaces the default, and restores it on delete', async ({
    openAs,
    accounts,
  }) => {
    const account = accounts.keyOwner
    const { page } = await openAs('keyOwner')
    const { api, dispose } = await newApi(account.token)
    try {
      await page.goto('/profile')
      const upload = page.getByLabel('Upload avatar image')

      // Client-side type validation.
      await upload.setInputFiles({
        name: 'not-an-image.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('plain text is not an avatar'),
      })
      await expect(page.getByText('Only PNG, JPG, and WEBP images are supported.')).toBeVisible()

      // Client-side size validation for files above the 2 MB avatar cap.
      await upload.setInputFiles({
        name: 'too-big.png',
        mimeType: 'image/png',
        buffer: Buffer.alloc(2 * 1024 * 1024 + 64, 1),
      })
      await expect(page.getByText(/exceeds the 2 MB limit/)).toBeVisible()

      // Server-side validation rejects spoofed content even if the client is bypassed.
      const spoofed = await api.put('/api/users/me/avatar', {
        multipart: {
          file: { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not a png') },
        },
      })
      expect(spoofed.status()).toBe(400)

      const png = Buffer.from(PNG_1X1_BASE64, 'base64')
      const [uploaded] = await Promise.all([
        page.waitForResponse(
          r => new URL(r.url()).pathname === '/api/users/me/avatar' && r.request().method() === 'PUT',
        ),
        upload.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png }),
      ])
      expect(uploaded.status()).toBe(200)
      await expect(page.getByText('Avatar updated.', { exact: true })).toBeVisible()

      await page.reload()
      const remove = page.getByRole('button', { name: 'Remove', exact: true })
      await expect(remove).toBeVisible()
      const meResponse = await api.get('/api/users/me')
      expect(meResponse.status()).toBe(200)
      const profile = (await meResponse.json()) as { avatarUrl: string }
      expect(profile.avatarUrl).toMatch(/\/api\/files\/avatars\//)
      const storedAvatar = await api.get(profile.avatarUrl)
      expect(storedAvatar.status()).toBe(200)
      expect(Buffer.from(await storedAvatar.body()).equals(png)).toBe(true)

      const [removed] = await Promise.all([
        page.waitForResponse(
          r => new URL(r.url()).pathname === '/api/users/me/avatar' && r.request().method() === 'DELETE',
        ),
        remove.click(),
      ])
      expect(removed.status()).toBe(204)
      await expect(page.getByText('Default avatar restored.', { exact: true })).toBeVisible()
      await page.reload()
      await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Upload', exact: true })).toBeVisible()
      const afterResponse = await api.get('/api/users/me')
      const after = (await afterResponse.json()) as { avatarUrl: string }
      expect(after.avatarUrl).toBe('/api/files/avatars/default')
    } finally {
      await dispose()
    }
  })
})
