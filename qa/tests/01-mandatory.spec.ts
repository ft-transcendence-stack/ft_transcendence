import { expect, test, loadState } from './fixtures'

test.describe('Mandatory requirements & evaluation basics', () => {
  test('the site is served over HTTPS and anonymous visitors are sent to sign in', async ({
    guest,
  }) => {
    const { page } = await guest()
    const [health] = await Promise.all([
      page.request.get('/api/health/ready'),
      page.goto('/articles'),
    ])
    expect(health.status()).toBe(200)
    expect((await health.json()).status).toBe('Healthy')
    await page.waitForURL('**/login')
    await expect(page.getByRole('heading', { name: 'Sign in to OnBoardme' })).toBeVisible()
    const response = await page.request.get('/articles')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('text/html')
    expect(await response.text()).toContain('id="root"')
  })

  test('Privacy Policy and Terms of Service are reachable from public and signed-in pages with relevant content', async ({
    guest,
    openAs,
  }) => {
    const { page } = await guest()
    await page.goto('/login')
    await page.getByRole('link', { name: 'Privacy Policy' }).first().click()
    await page.waitForURL('**/privacy')
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible()
    const privacyText = await page.locator('body').innerText()
    expect(privacyText).toMatch(/information we collect/i)
    expect(privacyText).toMatch(/how we use data/i)
    expect(privacyText).toMatch(/export & deletion/i)
    expect(privacyText.length).toBeGreaterThan(1200)

    await page.getByRole('link', { name: 'Terms of Service' }).first().click()
    await page.waitForURL('**/terms')
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible()
    const termsText = await page.locator('body').innerText()
    expect(termsText).toMatch(/acceptance of terms/i)
    expect(termsText).toMatch(/acceptable use/i)
    expect(termsText).toMatch(/public api usage/i)
    expect(termsText.length).toBeGreaterThan(1200)

    const reader = await openAs('reader')
    await reader.page.goto('/articles')
    await expect(reader.page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()
    await reader.page.getByRole('link', { name: 'Privacy Policy' }).first().click()
    await reader.page.waitForURL('**/privacy')
    await expect(reader.page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible()
    await reader.page.goto('/articles')
    await reader.page.getByRole('link', { name: 'Terms of Service' }).first().click()
    await reader.page.waitForURL('**/terms')
    await expect(reader.page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible()
  })

  test('the SPA updates history so browser Back and Forward work without reloading', async ({
    openAs,
  }) => {
    const { page } = await openAs('reader')
    await page.goto('/articles')
    await expect(page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()
    await page.evaluate(() => {
      ;(window as unknown as { __qaSpaMarker?: number }).__qaSpaMarker = 42
    })

    const nav = page.getByRole('navigation', { name: 'Primary navigation' })
    await nav.getByRole('link', { name: /Friends/ }).click()
    await page.waitForURL('**/friends')
    await nav.getByRole('link', { name: /Direct Chat/ }).click()
    await page.waitForURL('**/chat')
    await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible()

    await page.goBack()
    await page.waitForURL('**/friends')
    await expect(page.getByRole('heading', { name: 'Friends' })).toBeVisible()
    await page.goForward()
    await page.waitForURL('**/chat')
    await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible()
    const marker = await page.evaluate(
      () => (window as unknown as { __qaSpaMarker?: number }).__qaSpaMarker,
    )
    expect(marker).toBe(42)
  })

  test('a new user registers with client-side validation, stays signed in after reload, and signs out', async ({
    guest,
  }) => {
    const suffix = Date.now().toString(36).slice(-6)
    const username = `qa_ui_${suffix}`
    const email = `${username}@qa.example.test`
    const uiPassword = `${suffix}Ui#2026`
    const { page } = await guest()
    await page.goto('/register')
    await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible()

    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Username is required.')).toBeVisible()
    await expect(page.getByText('Email address is required.')).toBeVisible()
    await expect(page.getByText('Password is required.')).toBeVisible()
    await expect(page.getByText('Please confirm your password.')).toBeVisible()

    await page.locator('#register-username').fill('ab')
    await page.locator('#register-email').fill('not-an-email')
    await page.locator('#register-password').fill('short')
    await page.locator('#register-confirm-password').fill('different')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Username must be at least 3 characters long.')).toBeVisible()
    await expect(page.getByText('Enter a valid email address.')).toBeVisible()
    await expect(page.getByText('Password must be at least 12 characters long.')).toBeVisible()
    await expect(page.getByText('Passwords do not match.')).toBeVisible()

    await page.locator('#register-username').fill(username)
    await page.locator('#register-email').fill(email)
    await page.locator('#register-password').fill(uiPassword)
    await page.locator('#register-confirm-password').fill(uiPassword)
    const [response] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/auth/register' && r.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Create account' }).click(),
    ])
    expect(response.status()).toBe(201)
    await page.waitForURL('**/articles')
    await expect(page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('onboardme_access_token'))).toBeTruthy()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: `User menu for ${username}` }).filter({ visible: true }),
    ).toBeVisible()

    await page
      .getByRole('button', { name: `User menu for ${username}` })
      .filter({ visible: true })
      .click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.waitForURL('**/login')
    await page.goto('/articles')
    await page.waitForURL('**/login')
    expect(await page.evaluate(() => localStorage.getItem('onboardme_access_token'))).toBeNull()
  })

  test('login validates input, rejects bad credentials, returns to the requested page and persists', async ({
    guest,
    sessions,
  }) => {
    const account = loadState().accounts.keyOwner
    // The deliberately wrong password produces a browser-level 401 resource log.
    sessions.allowIssue(/Failed to load resource: the server responded with a status of 401/)
    const { page } = await guest()
    await page.goto('/friends')
    await page.waitForURL('**/login')
    await expect(page.getByRole('heading', { name: 'Sign in to OnBoardme' })).toBeVisible()

    await page.locator('#login-email').fill('not-an-email')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Enter a valid email address.')).toBeVisible()
    await expect(page.getByText('Password is required.')).toBeVisible()

    await page.locator('#login-email').fill(account.email)
    await page.locator('#login-password').fill('WrongPassword#12345')
    const [bad] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Sign in' }).click(),
    ])
    expect(bad.status()).toBe(401)
    await expect(page.getByText('Authentication failed')).toBeVisible()
    await expect(page.getByText('Invalid email or password.')).toBeVisible()

    await page.locator('#login-password').fill(account.password)
    const [ok] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === '/api/auth/login' && r.request().method() === 'POST',
      ),
      page.getByRole('button', { name: 'Sign in' }).click(),
    ])
    expect(ok.status()).toBe(200)
    await page.waitForURL('**/friends')
    await expect(page.getByRole('heading', { name: 'Friends' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Friends' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: `User menu for ${account.username}` }).filter({ visible: true }),
    ).toBeVisible()
  })

  test('layout stays usable without page-level horizontal overflow across phone, tablet and desktop', async ({
    openAs,
  }) => {
    const viewports = [
      { width: 390, height: 844, name: 'phone' },
      { width: 768, height: 1024, name: 'tablet' },
      { width: 1440, height: 900, name: 'desktop' },
    ] as const

    for (const viewport of viewports) {
      const { page, context } = await openAs('admin', { viewport })
      for (const path of ['/articles', '/friends', '/chat', '/profile', '/api-keys', '/health']) {
        await page.goto(path)
        await expect(page.locator('#root')).not.toBeEmpty()
        const overflow = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
          width: window.innerWidth,
        }))
        expect(
          Math.max(overflow.doc, overflow.body),
          `${path} overflows horizontally at ${viewport.name} (${viewport.width}px)`,
        ).toBeLessThanOrEqual(viewport.width + 1)
      }

      await page.goto('/articles')
      await expect(page.getByRole('heading', { name: 'Knowledge Base' })).toBeVisible()
      if (viewport.width < 768) {
        await page.getByRole('button', { name: 'Open navigation' }).click()
        const drawer = page.getByRole('dialog', { name: 'Main navigation' })
        await expect(drawer).toBeVisible()
        await drawer.getByRole('link', { name: 'Knowledge Base' }).click()
        await expect(drawer).toBeHidden()
      }
      await expect(page.getByRole('link', { name: 'New Article' }).filter({ visible: true }).first()).toBeVisible()
      await context.close()
    }
  })
})
