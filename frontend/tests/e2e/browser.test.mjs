import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createComposeStack, fixturePassword } from '../environment/compose-stack.mjs'

const stack = createComposeStack()
const { compose, request, register } = stack
let browser

before(async () => {
  browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL })
  stack.start()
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
    await visit(page, '/friends')
    await page.getByRole('tab', { name: /Pending Requests/ }).click()
    const accepted = await submitForResponse(page, `/api/friends/requests/${incoming.requestId}/accept`, 'POST', () =>
      page.getByRole('button', { name: 'Accept', exact: true }).click())
    assert.equal(accepted.status(), 200)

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
  }, receiver)
})
