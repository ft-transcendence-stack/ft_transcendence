import assert from 'node:assert/strict'
import { test } from 'node:test'

const baseUrl = process.env.SMOKE_BASE_URL ?? 'https://localhost:8443'

async function check(path, expectedStatus, expectedContentType) {
  const response = await fetch(new URL(path, baseUrl), {
    signal: AbortSignal.timeout(5_000),
    redirect: 'error',
  })
  assert.equal(response.status, expectedStatus, `${path} on ${baseUrl}`)
  assert.match(response.headers.get('content-type') ?? '', expectedContentType, path)
  return response
}

test('the home page and a directly opened React route are served as HTML', async () => {
  for (const path of ['/', '/api-keys']) {
    const response = await check(path, 200, /text\/html/)
    assert.match(await response.text(), /id="root"/)
  }
})

test('the API is alive and ready to use PostgreSQL', async () => {
  for (const path of ['/api/health', '/api/health/ready']) {
    const response = await check(path, 200, /application\/json/)
    assert.equal((await response.json()).status, 'Healthy')
  }
})

test('an anonymous request cannot read a profile', async () => {
  const response = await check('/api/auth/me', 401, /application\/problem\+json/)
  assert.equal((await response.json()).status, 401)
})

test('the public catalog requires a key', async () => {
  const response = await check('/api/public/v1/categories', 401, /application\/problem\+json/)
  assert.match(response.headers.get('www-authenticate') ?? '', /ApiKey/i)
})
