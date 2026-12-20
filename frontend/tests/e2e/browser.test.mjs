import assert from 'node:assert/strict'
import { createHash, X509Certificate } from 'node:crypto'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createComposeStack, fixturePassword } from '../environment/compose-stack.mjs'

const stack = createComposeStack()
const { compose, request, register } = stack
let browser
let hubTestAccount

function getHubTestAccount() {
  hubTestAccount ??= register('browserhubfixture')
  return hubTestAccount
}

before(async () => {
  stack.start()
  const certificate = new X509Certificate(stack.certificate)
  const publicKey = certificate.publicKey.export({ type: 'spki', format: 'der' })
  const fingerprint = createHash('sha256').update(publicKey).digest('base64')
  browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL,
    args: [`--ignore-certificate-errors-spki-list=${fingerprint}`],
  })
}, { timeout: 340_000 })

after(async () => {
  try {
    await browser?.close()
  } finally {
    stack.stop()
  }
})

async function withPage(run, account) {
  const page = await browser.newPage({
    storageState: account ? {
      cookies: [],
      origins: [{
        origin: stack.baseUrl,
        localStorage: [{ name: 'onboardme_access_token', value: account.token }],
      }],
    } : undefined,
  })
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    const result = await run(page)
    assert.deepEqual(errors, [], 'The browser should have no uncaught JavaScript errors')
    return result
  } finally {
    await page.close()
  }
}

function visit(page, path) {
  return page.goto(stack.baseUrl + path)
}

async function submitForResponse(page, path, method, action) {
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === method),
    action(),
  ])
  return response
}

async function signIn(page, username) {
  await visit(page, '/login')
  await page.locator('#login-email').fill(`${username}@example.test`)
  await page.locator('#login-password').fill(fixturePassword)
  const response = await submitForResponse(page, '/api/auth/login', 'POST', () =>
    page.locator('button[type=submit]').click())
  assert.equal(response.status(), 200)
  await page.waitForURL('**/articles')
  return response.json()
}

test('a new member can register in Chromium and sign in from a fresh session', async () => {
  await withPage(async page => {
    await visit(page, '/register')
    await page.locator('#register-username').fill('browsermember')
    await page.locator('#register-email').fill('browsermember@example.test')
    await page.locator('#register-password').fill(fixturePassword)
    await page.locator('#register-confirm-password').fill(fixturePassword)
    const response = await submitForResponse(page, '/api/auth/register', 'POST', () =>
      page.locator('button[type=submit]').click())
    assert.equal(response.status(), 201)
    await page.waitForURL('**/articles')
  })

  await withPage(async page => {
    const account = await signIn(page, 'browsermember')
    await page.reload()
    const profile = await (await request('/api/auth/me', { token: account.token })).json()
    assert.equal(profile.username, 'browsermember')
    await page.getByLabel('Search articles by title, content, or tag').waitFor()
  })
})

test('authenticated tabs start one notification connection per load without cancellation errors', async () => {
  const account = await getHubTestAccount()
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => withPage(async page => {
    const failures = []
    let negotiations = 0
    page.on('console', message => {
      if (/failed to start the connection|stopped during negotiation/i.test(message.text())) {
        failures.push(message.text())
      }
    })
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/hub/notifications/negotiate') negotiations++
    })

    await visit(page, '/articles')
    for (let load = 1; load <= 5; load++) {
      if (load > 1) await page.reload()
      await page.getByText('LIVE', { exact: true }).waitFor()
      assert.deepEqual(failures, [], `SignalR console failures on load ${load}`)
      assert.equal(negotiations, load, `Expected one notification negotiation on load ${load}`)
    }
  }, account)))
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason
  }
})

test('the document declares a real SVG favicon', async () => {
  await withPage(async page => {
    await visit(page, '/login')
    const href = await page.locator('link[rel="icon"]').getAttribute('href')
    assert.equal(href, '/favicon.svg')
    const icon = await page.evaluate(async path => {
      const response = await fetch(path)
      return {
        status: response.status,
        contentType: response.headers.get('content-type'),
        body: await response.text(),
      }
    }, href)
    assert.equal(icon.status, 200)
    assert.match(icon.contentType, /^image\/svg\+xml\b/)
    assert.match(icon.body, /<svg\b/)
  })
})

test('leaving chat during negotiation cancels the attempt and returning opens one socket', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const chatNegotiation = '**/hub/chat/negotiate?*'
    const release = Promise.withResolvers()
    const failures = []
    const chatSockets = []
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname === '/hub/chat') chatSockets.push(socket)
    })
    page.on('console', message => {
      if (/stopped during negotiation/i.test(message.text())) failures.push(message.text())
    })
    await page.route(chatNegotiation, async route => {
      await release.promise
      await route.continue()
    }, { times: 1 })

    await visit(page, '/articles')
    try {
      await Promise.all([
        page.waitForRequest(chatNegotiation),
        page.getByRole('link', { name: 'Direct Chat' }).click(),
      ])
      await page.getByRole('link', { name: 'Knowledge Base' }).click()
      await page.getByLabel('Search articles by title, content, or tag').waitFor()
    } finally {
      release.resolve()
    }

    const handshake = page.waitForEvent('websocket', socket => new URL(socket.url()).pathname === '/hub/chat')
      .then(socket => socket.waitForEvent('framereceived', frame => String(frame.payload).startsWith('{}\x1e')))
    await page.getByRole('link', { name: 'Direct Chat' }).click()
    await handshake
    assert.equal(chatSockets.length, 1)
    assert.deepEqual(failures, [])
  }, account)
})

test('temporary initial negotiation failures are logged and recover without refreshing', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const statuses = []
    page.on('response', response => {
      if (new URL(response.url()).pathname === '/hub/notifications/negotiate') {
        statuses.push(response.status())
      }
    })
    await page.route('**/hub/notifications/negotiate?*', route =>
      route.fulfill({ status: 503, body: 'Deliberate test outage' }), { times: 2 })
    const failure = page.waitForEvent('console', message =>
      message.type() === 'error' && /failed to start the connection.*503/i.test(message.text()))
    await visit(page, '/articles')
    await failure
    await page.getByText('OFFLINE', { exact: true }).waitFor()
    await page.getByText('LIVE', { exact: true }).waitFor()
    assert.deepEqual(statuses, [503, 503, 200])
  }, account)
})

for (const { status, expectedAttempts } of [
  { status: 403, expectedAttempts: 1 },
  { status: 503, expectedAttempts: 4 },
]) {
  test(`initial SignalR failure ${status} stops after ${expectedAttempts} attempt(s)`, async () => {
    const account = await getHubTestAccount()
    await withPage(async page => {
      let attempts = 0
      await page.route('**/hub/notifications/negotiate?*', route => {
        attempts++
        return route.fulfill({ status, body: 'Deliberate test failure' })
      })
      // The inbox request starts after the connection succeeds or exhausts its attempts.
      const inbox = page.waitForResponse(response => new URL(response.url()).pathname === '/api/notifications')
      await visit(page, '/articles')
      assert.equal((await inbox).status(), 200)
      await page.getByText('OFFLINE', { exact: true }).waitFor()
      assert.equal(attempts, expectedAttempts)
    }, account)
  })
}

test('notifications reconnect after repeated drops without reloading the page', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const sockets = []
    await page.routeWebSocket(url => url.pathname === '/hub/notifications', socket => {
      sockets.push(socket)
      socket.connectToServer()
    })

    await visit(page, '/articles')
    await page.getByText('LIVE', { exact: true }).waitFor()
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal(sockets.length, attempt)
      const negotiated = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/hub/notifications/negotiate')
      await sockets.at(-1).close({ code: 1011, reason: 'Simulated transport drop' })
      assert.equal((await negotiated).status(), 200)
      await page.getByText('LIVE', { exact: true }).waitFor()
    }
    assert.equal(sockets.length, 4)
  }, account)
})

test('an author saves a draft, an admin publishes it, and a reader finds it through search', async () => {
  await register('browservaultadmin')
  const author = await register('browserauthor')
  const reader = await register('browserreader')
  compose(['exec', '-T', 'backend', 'dotnet', 'OnBoardMe.Api.dll', '--promote-admin', 'browservaultadmin@example.test'])
  const title = 'Browser article lifecycle'
  const content = 'Distinctive UI search phrase'
  let draft
  const admin = await withPage(page => signIn(page, 'browservaultadmin'))
  const category = await (await request('/api/categories', {
    method: 'POST', status: 201, token: admin.token, body: { name: 'Browser fixtures' },
  })).json()

  await withPage(async page => {
    await visit(page, '/articles/new')
    await page.locator('#article-title').fill(title)
    await page.locator('#article-content').fill(content)
    await page.locator('#article-category').selectOption(String(category.id))
    const saved = await submitForResponse(page, '/api/articles', 'POST', () =>
      page.getByRole('button', { name: 'Save Draft', exact: true }).click())
    assert.equal(saved.status(), 201)
    draft = await saved.json()
    assert.equal(draft.status, 0)
  }, author)

  await withPage(async page => {
    await visit(page, `/articles/${draft.id}/edit`)
    const published = await submitForResponse(page, `/api/articles/${draft.id}`, 'PUT', () =>
      page.getByRole('button', { name: 'Publish', exact: true }).click())
    assert.equal(published.status(), 200)
    assert.equal((await published.json()).status, 1)
  }, admin)

  await withPage(async page => {
    const unhandledEvents = []
    const commentSockets = []
    page.on('console', message => {
      if (message.type() === 'warning' && /No client method/.test(message.text())) {
        unhandledEvents.push(message.text())
      }
    })
    await page.routeWebSocket(url => url.pathname === '/hub/notifications' && url.searchParams.get('stream') === 'comments', socket => {
      commentSockets.push(socket)
      socket.connectToServer()
    })
    await visit(page, '/articles')
    await page.getByText(title, { exact: true }).waitFor()
    const [results] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === '/api/articles/search' && url.searchParams.get('query') === content
      }),
      page.getByLabel('Search articles by title, content, or tag').fill(content),
    ])
    assert.equal(results.status(), 200)
    assert.deepEqual((await results.json()).items.map(article => article.id), [draft.id])
    await page.getByText(title, { exact: true }).click()
    await page.waitForURL(`**/articles/${draft.id}`)
    await page.getByText(content, { exact: true }).waitFor()

    const discussion = page.getByRole('complementary', { name: 'Live Discussion' }).filter({ visible: true }).first()
    await discussion.getByText('Live', { exact: true }).waitFor()
    await page.getByRole('button', { name: /unread notifications/ }).click()
    await request('/api/articles', {
      method: 'POST', status: 201, token: admin.token,
      body: { title: 'Separate workspace broadcast', content: 'The reader is already in another article.', categoryId: category.id, status: 1 },
    })
    await page.getByRole('button', { name: /Article created/ }).waitFor()
    await page.keyboard.press('Escape')
    assert.deepEqual(unhandledEvents, [], 'A comment-only connection must not receive workspace events')
    assert.equal(commentSockets.length, 1)

    const renegotiate = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === '/hub/notifications/negotiate' && url.searchParams.get('stream') === 'comments'
    })
    await commentSockets[0].close({ code: 1011, reason: 'Simulated discussion disconnect' })
    assert.equal((await renegotiate).status(), 200)
    await discussion.getByText('Live', { exact: true }).waitFor()
    assert.equal(commentSockets.length, 2)
    await request(`/api/articles/${draft.id}/comments`, {
      method: 'POST', status: 201, token: author.token, body: { content: 'Live comment after reconnect' },
    })
    await discussion.getByText('Live comment after reconnect', { exact: true }).waitFor()
    assert.deepEqual(unhandledEvents, [])

    await discussion.getByRole('textbox', { name: 'New comment' }).fill('Persisted Chromium comment')
    const comment = await submitForResponse(page, `/api/articles/${draft.id}/comments`, 'POST', () =>
      discussion.getByRole('button', { name: 'Post', exact: true }).click())
    assert.equal(comment.status(), 201)
    await page.reload()
    await discussion.getByText('Persisted Chromium comment', { exact: true }).waitFor()
  }, reader)
})

test('the API Keys page issues a usable key and revokes it', async () => {
  const owner = await register('browserkeyowner')
  await withPage(async page => {
    await visit(page, '/api-keys')
    await page.getByRole('heading', { name: 'Public API Keys' }).waitFor()
    await page.getByRole('button', { name: 'Generate New Key' }).click()
    await page.locator('#api-key-name').fill('Chromium fixture key')
    const generated = await submitForResponse(page, '/api/api-keys', 'POST', () =>
      page.getByRole('button', { name: 'Generate Key', exact: true }).click())
    assert.equal(generated.status(), 201)
    const { key, metadata } = await generated.json()
    const dialog = page.getByRole('dialog')
    const secret = dialog.locator('code')
    await secret.waitFor()
    assert.ok(await secret.innerText() === key, 'The dialog should show the issued key')
    const headers = { 'X-API-Key': key }
    await request('/api/public/v1/categories', { headers })

    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByRole('button', { name: 'Revoke', exact: true }).click()
    const revoked = await submitForResponse(page, `/api/api-keys/${metadata.id}`, 'DELETE', () =>
      dialog.getByRole('button', { name: 'Revoke Key', exact: true }).click())
    assert.equal(revoked.status(), 204)
    await request('/api/public/v1/categories', { headers, status: 401 })
  }, owner)
})

test('a member accepts a friend request and replies from the chat page', async () => {
  const sender = await register('browserchatsender')
  const receiver = await register('browserchatreceiver')
  const incoming = await (await request(`/api/friends/requests/${receiver.id}`, {
    method: 'POST', status: 201, token: sender.token,
  })).json()

  await withPage(async page => {
    const presenceWarnings = []
    page.on('console', message => {
      if (message.type() === 'warning' && /No client method with the name 'user(?:online|offline)'/i.test(message.text())) {
        presenceWarnings.push(message.text())
      }
    })
    await visit(page, '/friends')
    await page.getByText('LIVE', { exact: true }).waitFor()
    await page.getByRole('tab', { name: /Pending Requests/ }).click()
    const accepted = await submitForResponse(page, `/api/friends/requests/${incoming.requestId}/accept`, 'POST', () =>
      page.getByRole('button', { name: 'Accept', exact: true }).click())
    assert.equal(accepted.status(), 200)

    const friend = page.getByRole('listitem').filter({ hasText: '@browserchatsender' })
    await page.getByRole('tab', { name: /All Friends/ }).click()
    await friend.getByText('Offline', { exact: true }).waitFor()
    await withPage(async senderPage => {
      await visit(senderPage, '/profile')
      await senderPage.getByRole('status', { name: 'Live presence' }).getByText('Online', { exact: true }).waitFor()
      await friend.getByText('Online', { exact: true }).waitFor()
      await withPage(async secondTab => {
        await visit(secondTab, '/articles')
        await secondTab.getByText('LIVE', { exact: true }).waitFor()
        await visit(senderPage, '/privacy')
        assert.equal(await friend.getByText('Online', { exact: true }).count(), 1)
      }, sender)
      await friend.getByText('Offline', { exact: true }).waitFor()
    }, sender)

    for (let reconnect = 0; reconnect < 2; reconnect++) {
      await withPage(async senderPage => {
        // The sender only opens the notifications hub here; presence must still reach the friend's chat hub.
        await visit(senderPage, '/articles')
        await friend.getByText('Online', { exact: true }).waitFor()
      }, sender)
      await friend.getByText('Offline', { exact: true }).waitFor()
    }

    await request(`/api/chat/messages/${receiver.id}`, {
      method: 'POST', status: 201, token: sender.token, body: { content: 'Incoming chat fixture' },
    })
    await visit(page, '/chat')
    await page.getByRole('button', { name: /browserchatsender.*Incoming chat fixture/ }).click()
    const message = page.getByRole('textbox', { name: 'Message browserchatsender' })
    await message.fill('Reply from Chromium')
    const sent = await submitForResponse(page, `/api/chat/messages/${sender.id}`, 'POST', () => message.press('Enter'))
    assert.equal(sent.status(), 201)
    const history = await (await request(`/api/chat/messages/${receiver.id}`, { token: sender.token })).json()
    assert.ok(history.items.some(item => item.content === 'Reply from Chromium'))
    assert.deepEqual(presenceWarnings, [], 'Live presence should not send events to an unsubscribed hub')
  }, receiver)
})

test('Friends tabs support keyboard navigation, wraparound and linked panels', async () => {
  await withPage(async page => {
    await visit(page, '/friends')
    const tabs = page.getByRole('tablist', { name: 'Friends sections' })
    const assertActive = async name => {
      const tab = tabs.getByRole('tab', { name, selected: true })
      assert.equal(await tab.getAttribute('tabindex'), '0')
      assert.ok(await tab.evaluate(element => element.ownerDocument.activeElement === element))
      assert.equal(await page.getByRole('tabpanel', { name }).getAttribute('id'), await tab.getAttribute('aria-controls'))
      assert.equal(await tabs.locator('[role="tab"][tabindex="0"]').count(), 1)
    }

    await tabs.getByRole('tab', { name: /All Friends/ }).focus()
    await page.keyboard.press('ArrowRight')
    await assertActive(/Pending Requests/)
    await page.keyboard.press('End')
    await assertActive('Find Users')
    await page.keyboard.press('ArrowRight')
    await assertActive(/All Friends/)
    await page.keyboard.press('ArrowLeft')
    await assertActive('Find Users')
    await page.keyboard.press('Home')
    await assertActive(/All Friends/)
    await page.keyboard.press('Tab')
    assert.ok(await page.getByRole('tabpanel', { name: /All Friends/ }).evaluate(element =>
      element.contains(element.ownerDocument.activeElement)))
    const shortcut = page.getByRole('button', { name: 'Find Users', exact: true })
    await shortcut.focus()
    await page.keyboard.press('Enter')
    await assertActive('Find Users')
  }, await getHubTestAccount())
})

test('profile edits persist and the default avatar cannot be removed', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    await page.addInitScript(() => localStorage.setItem('onboardme_user_presence', 'Offline'))
    await visit(page, '/profile')
    const presence = page.getByRole('status', { name: 'Live presence' })
    await presence.getByText('Online', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('Bio & Role Focus').count(), 0)
    const userMenu = page.getByRole('button', { name: 'User menu for browserhubfixture' }).filter({ visible: true })
    await userMenu.click()
    assert.equal(await page.getByRole('menuitem', { name: /^Status:/ }).count(), 0)
    await page.keyboard.press('Escape')

    const username = page.getByLabel('Username', { exact: true })
    const save = page.getByRole('button', { name: 'Save changes' })
    await username.fill('ab')
    await save.click()
    await page.getByText('Username must be at least 3 characters long.').waitFor()
    await username.fill('browserprofileupdated')
    await save.click()
    await page.getByText('Profile changes saved.').waitFor()

    const remove = page.getByRole('button', { name: 'Remove', exact: true })
    assert.equal(await remove.count(), 0)
    const upload = page.getByLabel('Upload avatar image')
    await upload.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
    await page.getByText('Only PNG, JPG, and WEBP images are supported.').waitFor()
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 16
      return canvas.toDataURL('image/png').split(',')[1]
    })
    await upload.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await page.getByText('Avatar updated.', { exact: true }).waitFor()
    await page.reload()
    await remove.waitFor()
    assert.equal(await username.inputValue(), 'browserprofileupdated')
    const profile = await (await request('/api/users/me', { token: account.token })).json()
    const storedAvatar = await request(profile.avatarUrl)
    assert.deepEqual(Buffer.from(await storedAvatar.arrayBuffer()), Buffer.from(png, 'base64'))

    await remove.click()
    await page.getByText('Default avatar restored.', { exact: true }).waitFor()
    assert.equal(await remove.count(), 0)
    await page.reload()
    await page.getByRole('button', { name: 'Upload', exact: true }).waitFor()
    assert.equal(await remove.count(), 0)
    const resetProfile = await (await request('/api/users/me', { token: account.token })).json()
    assert.equal(resetProfile.avatarUrl, '/api/files/avatars/default')
  }, account)
})

test('the sidebar and health page agree through real database and API outages', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const sidebar = page.getByRole('navigation', { name: 'Primary navigation' })
    const heading = page.getByRole('heading', { name: 'System Health', exact: true }).locator('..')
    await visit(page, '/health')
    await heading.getByText('Healthy', { exact: true }).waitFor()
    try {
      compose(['stop', 'db'])
      await page.getByRole('button', { name: 'Refresh Status' }).click()
      await heading.getByText('Degraded', { exact: true }).waitFor()
      await sidebar.getByLabel('Health status: Degraded').waitFor({ timeout: 3000 })
      await page.getByRole('listitem').filter({ hasText: 'PostgreSQL Database' }).getByText('Unhealthy', { exact: true }).waitFor()
    } finally {
      compose(['start', '--wait', '--wait-timeout', '30', 'db'], 45_000)
    }
    await page.getByRole('button', { name: 'Refresh Status' }).click()
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    await heading.getByText('Healthy', { exact: true }).waitFor()

    try {
      compose(['stop', 'backend'])
      await page.getByRole('button', { name: 'Refresh Status' }).click()
      await page.getByText('Health probe failed').waitFor()
      await sidebar.getByLabel('Health status: Unhealthy').waitFor()
      await heading.getByText('Unhealthy', { exact: true }).waitFor()
      assert.equal(await page.getByRole('listitem').filter({ hasText: 'API Server' }).count(), 0)
    } finally {
      compose(['start', '--wait', '--wait-timeout', '30', 'backend'], 45_000)
    }
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await heading.getByText('Healthy', { exact: true }).waitFor()
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    assert.equal(await page.getByText('Health probe failed').count(), 0)
  }, account)
})

test('health starts unknown, rejects false readiness and recovers by polling off the health page', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const sidebar = page.getByRole('navigation', { name: 'Primary navigation' })
    let readinessRequests = 0
    const initialProbe = Promise.withResolvers()
    await page.clock.install()
    await page.route('**/api/health/ready', async route => {
      readinessRequests++
      if (readinessRequests === 1) {
        await initialProbe.promise
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Proxy fallback</html>' })
      } else {
        await route.continue()
      }
    })
    try {
      await visit(page, '/articles')
      await sidebar.getByLabel('Health status: Unknown').waitFor()
    } finally {
      initialProbe.resolve()
    }
    await sidebar.getByLabel('Health status: Degraded').waitFor()
    assert.equal(readinessRequests, 1)
    await page.clock.fastForward(30_000)
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    assert.equal(readinessRequests, 2)
    await sidebar.getByRole('link', { name: /^System Health/ }).click()
    const heading = page.getByRole('heading', { name: 'System Health', exact: true }).locator('..')
    await heading.getByText('Healthy', { exact: true }).waitFor()
    assert.equal(readinessRequests, 2)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    assert.equal(readinessRequests, 2)
  }, account)
})

test('a hung probe times out and manual refresh recovers both indicators', async () => {
  const account = await getHubTestAccount()
  await withPage(async page => {
    const sidebar = page.getByRole('navigation', { name: 'Primary navigation' })
    const release = Promise.withResolvers()
    await page.route('**/api/health', async route => {
      await release.promise
      await route.abort().catch(() => undefined)
    }, { times: 1 })
    try {
      await visit(page, '/health')
      await sidebar.getByLabel('Health status: Unhealthy').waitFor({ timeout: 8000 })
      await page.getByText('The API liveness endpoint is unavailable.').waitFor()
    } finally {
      release.resolve()
    }
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    await page.getByRole('heading', { name: 'System Health', exact: true }).locator('..')
      .getByText('Healthy', { exact: true }).waitFor()
  }, account)
})
