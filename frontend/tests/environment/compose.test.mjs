import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { HubConnectionBuilder, HttpTransportType, LogLevel } from '@microsoft/signalr'
import { createComposeStack } from './compose-stack.mjs'

const stack = createComposeStack()
const { compose, request, register } = stack
before(stack.start, { timeout: 340_000 })
after(stack.stop)

function nextEvent(connection, eventName, matches) {
  let listener
  const promise = new Promise((resolve) => {
    listener = (item) => {
      if (matches(item)) resolve(item)
    }
    connection.on(eventName, listener)
  })
  const timeout = AbortSignal.timeout(8_000)
  const deadline = new Promise((_, reject) => {
    timeout.addEventListener('abort', () => reject(new Error(`Missing SignalR event: ${eventName}`)), { once: true })
  })
  return Promise.race([promise, deadline]).finally(() => connection.off(eventName, listener))
}

test('Nginx serves the React entry point, readiness and the OpenAPI contract', async () => {
  const page = await request('/')
  assert.match(page.headers.get('content-type'), /text\/html/)
  const html = await page.text()
  assert.match(html, /id="root"/)
  const script = html.match(/<script[^>]+src="([^"]+main\.tsx[^"]*)"/)?.[1]
  assert.ok(script, 'Expected the frontend entry module')
  const entry = await request(script)
  assert.match(entry.headers.get('content-type'), /javascript/)
  assert.equal((await (await request('/api/health/ready')).json()).status, 'Healthy')

  const schema = await (await request('/swagger/v1/swagger.json')).json()
  assert.ok(schema.paths['/api/data/articles/import'].post)
  assert.deepEqual(schema.paths['/api/public/v1/articles'].get.security, [{ ApiKey: [] }])
})

test('PostgreSQL saves profiles and drafts while the API enforces article permissions', async () => {
  const member = await register('draftauthor')
  const viewer = await register('draftviewer')
  const unauthorized = await request('/api/auth/me', { status: 401 })
  assert.match(unauthorized.headers.get('content-type'), /application\/problem\+json/)
  const profile = await (await request('/api/auth/me', { token: member.token })).json()
  assert.equal(profile.username, 'draftauthor')

  const article = await (await request('/api/articles', {
    method: 'POST', token: member.token, status: 201,
    body: { title: 'Environment draft', content: 'Database-backed fixture.', category: 'Testing', status: 1 },
  })).json()
  assert.equal(article.status, 0, 'Only an administrator can publish')
  await request(`/api/articles/${article.id}`, { token: viewer.token, status: 403 })
  await request(`/api/articles/${article.id}/status`, {
    method: 'PATCH', token: member.token, status: 403, body: { status: 1 },
  })

  const file = new FormData()
  file.append('file', new Blob(['Environment attachment'], { type: 'text/plain' }), 'fixture.txt')
  const attachment = await (await request(`/api/articles/${article.id}/attachments`, {
    method: 'POST', token: member.token, status: 201, body: file,
  })).json()
  await request(attachment.downloadUrl, { token: viewer.token, status: 403 })
  assert.equal(await (await request(attachment.downloadUrl, { token: member.token })).text(), 'Environment attachment')
})

test('SignalR delivers chat through the proxy and REST can reload the saved message', async () => {
  const sender = await register('chatsender')
  const receiver = await register('chatreceiver')
  const connection = new HubConnectionBuilder()
    .withUrl(`${stack.baseUrl}/hub/chat`, {
      accessTokenFactory: () => receiver.token,
      transport: HttpTransportType.WebSockets,
    })
    .configureLogging(LogLevel.None)
    .build()
  const content = 'Environment test live message'

  try {
    await connection.start()
    const delivered = nextEvent(connection, 'ReceiveMessage', (item) => item.content === content)
    const [liveMessage, sent] = await Promise.all([
      delivered,
      request(`/api/chat/messages/${receiver.id}`, {
        method: 'POST', token: sender.token, status: 201, body: { content },
      }),
    ])
    assert.equal(liveMessage.id, (await sent.json()).id)
    assert.equal(liveMessage.senderId, sender.id)
    const history = await (await request(`/api/chat/messages/${sender.id}`, { token: receiver.token })).json()
    assert.ok(history.items.some((message) => message.id === liveMessage.id))
  } finally {
    await connection.stop()
  }
})

test('public API keys have independent limits and can be revoked', async () => {
  const owner = await register('keyowner')
  const path = '/api/public/v1/categories'
  await request(path, { status: 401 })

  const issue = async (name) => (await request('/api/api-keys', {
    method: 'POST', token: owner.token, status: 201, body: { name, rateLimitPerMinute: 1 },
  })).json()
  const first = await issue('First integration key')
  const second = await issue('Second integration key')
  const firstHeaders = { 'X-API-Key': first.key }
  await request(path, { headers: firstHeaders })
  const limited = await request(path, { headers: firstHeaders, status: 429 })
  assert.ok(limited.headers.get('Retry-After'))
  await request(path, { headers: { 'X-API-Key': second.key } })
  await request(`/api/api-keys/${first.metadata.id}`, { method: 'DELETE', token: owner.token, status: 204 })
  await request(path, { headers: firstHeaders, status: 401 })
})

test('liveness remains up during a database outage and readiness recovers', async () => {
  const account = await register('outagefixture')
  compose(['stop', 'db'])

  try {
    await request('/api/health')
    const readiness = await request('/api/health/ready', { status: 503 })
    assert.match(readiness.headers.get('content-type'), /application\/problem\+json/)
  } finally {
    compose(['start', '--wait', '--wait-timeout', '30', 'db'], 45_000)
  }

  assert.equal((await (await request('/api/health/ready')).json()).status, 'Healthy')
  const profile = await (await request('/api/auth/me', { token: account.token })).json()
  assert.equal(profile.username, 'outagefixture')
})
