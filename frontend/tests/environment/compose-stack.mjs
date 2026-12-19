import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const override = fileURLToPath(new URL('./compose.test.yml', import.meta.url))
export const fixturePassword = 'Environment fixture password'

export function createComposeStack({ backupEveryMinute = false } = {}) {
  const project = `onboardme-test-${randomBytes(5).toString('hex')}`
  const subnet = `172.30.${randomInt(0, 256)}`
  const password = randomBytes(24).toString('hex')
  const jwtSecret = randomBytes(32).toString('hex')
  const env = {
    ...process.env,
    POSTGRES_DB: 'onboardme_test',
    POSTGRES_USER: 'postgres',
    POSTGRES_PASSWORD: password,
    JWT_SECRET_KEY: jwtSecret,
    ASPNETCORE_ENVIRONMENT: 'Development',
    BACKUP_HOUR_UTC: backupEveryMinute ? '*' : '2',
    BACKUP_MINUTE_UTC: backupEveryMinute ? '*' : '0',
    BACKUP_RETENTION_DAYS: '14',
    TEST_NETWORK: `${subnet}.0/24`,
    TEST_NETWORK_RANGE: `${subnet}.128/25`,
    TEST_PROXY_ADDRESS: `${subnet}.2`,
  }
  let baseUrl
  let certificate
  let previousCertificates
  let stackAttempted = false

  function compose(args, timeout = 30_000, input) {
    const result = spawnSync('docker', [
      'compose', '--progress', 'quiet', '--env-file', '.env.example',
      '-p', project, '-f', 'docker-compose.yml', '-f', override, ...args,
    ], { cwd: root, env, input, encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 })
    if (result.error || result.status !== 0) {
      const output = [result.error?.message, result.stdout, result.stderr].filter(Boolean).join('\n')
      const sanitized = output.replaceAll(password, '[redacted]').replaceAll(jwtSecret, '[redacted]')
      throw new Error(`Docker Compose ${args.join(' ')} failed: ${sanitized.slice(-6000)}`)
    }
    return result.stdout.trim()
  }

  async function request(path, { status = 200, method = 'GET', token, body, headers } = {}) {
    const requestHeaders = new Headers(headers)
    if (token) requestHeaders.set('Authorization', `Bearer ${token}`)
    if (body !== undefined && !(body instanceof FormData)) {
      requestHeaders.set('Content-Type', 'application/json')
      body = JSON.stringify(body)
    }
    const response = await fetch(baseUrl + path, { method, headers: requestHeaders, body, signal: AbortSignal.timeout(8_000) })
    assert.equal(response.status, status, `${method} ${path}`)
    return response
  }

  async function register(username) {
    const response = await request('/api/auth/register', {
      status: 201, method: 'POST', body: {
        username, email: `${username}@example.test`, password: fixturePassword,
      },
    })
    return response.json()
  }

  return {
    get baseUrl() { return baseUrl },
    get certificate() { return certificate },
    compose,
    request,
    register,
    start() {
      compose(['config', '--quiet'])
      stackAttempted = true
      compose(['up', '--build', '-d', '--wait', '--wait-timeout', '90'], 300_000)
      baseUrl = `https://${compose(['port', 'proxy', '443'])}`
      certificate = compose(['exec', '-T', 'proxy', 'cat', '/etc/nginx/tls/localhost.crt'])
      previousCertificates = getCACertificates('default')
      setDefaultCACertificates([...previousCertificates, certificate])
    },
    stop() {
      if (previousCertificates) setDefaultCACertificates(previousCertificates)
      if (stackAttempted) compose(['--profile', 'recovery', 'down', '--volumes', '--timeout', '10'], 45_000)
    },
  }
}
