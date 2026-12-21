import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { request, type FullConfig } from '@playwright/test'

const qaDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(qaDir, '..')
const stateDir = path.join(qaDir, '.state')

export const BASE_URL = process.env.QA_BASE_URL ?? 'https://localhost:8443'
export const ACCOUNT_NAMES = ['admin', 'author', 'reader', 'peer', 'keyOwner'] as const
export type AccountName = (typeof ACCOUNT_NAMES)[number]

export interface QaAccount {
  name: AccountName | 'registered'
  id: number
  username: string
  email: string
  password: string
  token: string
  role: string | number
  storageStatePath: string
}

export interface QaState {
  runId: string
  baseUrl: string
  generatedAt: string
  password: string
  accounts: Record<string, QaAccount>
}

function loadEnvFile(): Record<string, string> {
  const values: Record<string, string> = {}
  try {
    const text = readFileSync(path.join(repoRoot, '.env'), 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim())
      if (match) values[match[1]] = match[2]
    }
  } catch {
    // .env is optional here; compose already knows its own defaults.
  }
  return values
}

function writeStorageState(file: string, token: string): void {
  writeFileSync(
    file,
    JSON.stringify(
      {
        cookies: [],
        origins: [
          {
            origin: BASE_URL,
            localStorage: [{ name: 'onboardme_access_token', value: token }],
          },
        ],
      },
      null,
      2,
    ),
  )
}

function writeRuntime(): void {
  // Expose database names (never passwords) to the Playwright process.
  const env = loadEnvFile()
  writeFileSync(
    path.join(stateDir, 'runtime.json'),
    JSON.stringify(
      {
        postgresDb: env.POSTGRES_DB ?? 'onboardme_db',
        postgresUser: env.POSTGRES_USER ?? 'postgres',
      },
      null,
      2,
    ),
  )
}

function isAdminRole(role: string | number): boolean {
  return role === 3 || role === '3' || role === 'Admin' || role === 'admin'
}

export default async function globalSetup(_config: FullConfig): Promise<void> {
  mkdirSync(path.join(stateDir, 'storage'), { recursive: true })

  const api = await request.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    timeout: 20_000,
  })

  try {
    let ready = false
    let lastError = ''
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const response = await api.get('/api/health/ready')
        if (response.ok()) {
          ready = true
          break
        }
        lastError = `HTTP ${response.status()} ${await response.text()}`
      } catch (error) {
        lastError = String(error)
      }
      await new Promise(resolve => setTimeout(resolve, 1500))
    }
    if (!ready) {
      throw new Error(
        `OnBoardme stack is not ready at ${BASE_URL} (${lastError}). ` +
          'Start it first from the repository root with: docker compose up --build -d --wait',
      )
    }

    // Reuse fixture accounts from an earlier run against the same stack while their
    // tokens are valid. Repeat runs stay fast and do not burn the auth rate limit.
    const existingStatePath = path.join(stateDir, 'accounts.json')
    if (existsSync(existingStatePath)) {
      const previous = JSON.parse(readFileSync(existingStatePath, 'utf8')) as QaState
      let reusable =
        previous.baseUrl === BASE_URL &&
        ACCOUNT_NAMES.every(name => Boolean(previous.accounts?.[name]))

      if (reusable) {
        for (const name of ACCOUNT_NAMES) {
          const account = previous.accounts[name]
          if (!existsSync(account.storageStatePath)) {
            reusable = false
            break
          }
          const me = await api.get('/api/auth/me', {
            headers: { Authorization: `Bearer ${account.token}` },
          })
          if (!me.ok()) {
            reusable = false
            break
          }
          const body = (await me.json()) as { role: string | number; username: string; email: string }
          account.role = body.role
          account.username = body.username
          account.email = body.email
          if (name === 'admin' && !isAdminRole(body.role)) {
            reusable = false
            break
          }
          writeStorageState(account.storageStatePath, account.token)
        }
      }

      if (reusable) {
        writeFileSync(existingStatePath, JSON.stringify(previous, null, 2))
        writeRuntime()
        return
      }
    }

    const runId = Date.now().toString(36).slice(-6)
    const fixturePassword = `${randomBytes(9).toString('hex')}Aa1!`
    const accounts: Record<string, QaAccount> = {}
    const usernames: Record<AccountName, string> = {
      admin: `qa_admin_${runId}`,
      author: `qa_author_${runId}`,
      reader: `qa_reader_${runId}`,
      peer: `qa_peer_${runId}`,
      keyOwner: `qa_keys_${runId}`,
    }

    for (const name of ACCOUNT_NAMES) {
      const username = usernames[name]
      const email = `${username}@qa.example.test`
      const response = await api.post('/api/auth/register', {
        data: { username, email, password: fixturePassword },
      })
      if (response.status() !== 201) {
        throw new Error(
          `Could not register QA fixture account ${name}: HTTP ${response.status()} ${await response.text()}`,
        )
      }
      const body = (await response.json()) as {
        token: string
        id: number
        username: string
        email: string
        role: string | number
      }
      const storageStatePath = path.join(stateDir, 'storage', `${name}.json`)
      accounts[name] = {
        name,
        id: body.id,
        username: body.username,
        email: body.email,
        password: fixturePassword,
        token: body.token,
        role: body.role,
        storageStatePath,
      }
    }

    // Promote the fixture admin with the documented operator command and refresh its token
    // so the JWT carries the Admin role claim.
    let promoted = false
    try {
      const output = execFileSync(
        'docker',
        [
          'compose',
          'exec',
          '-T',
          'backend',
          'dotnet',
          'OnBoardMe.Api.dll',
          '--promote-admin',
          accounts.admin.email,
        ],
        { cwd: repoRoot, encoding: 'utf8', timeout: 45_000 },
      )
      promoted = /Administrator role granted/i.test(output)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(
        `Failed to promote QA fixture admin through docker compose: ${detail}. ` +
          'The suite expects the default compose project started from the repository root.',
      )
    }
    if (!promoted) throw new Error('The promote-admin operator command did not confirm promotion.')

    const login = await api.post('/api/auth/login', {
      data: { email: accounts.admin.email, password: fixturePassword },
    })
    if (login.status() !== 200) {
      throw new Error(`Admin re-login failed: HTTP ${login.status()} ${await login.text()}`)
    }
    const loginBody = (await login.json()) as {
      token: string
      id: number
      username: string
      email: string
      role: string | number
    }
    accounts.admin.token = loginBody.token
    accounts.admin.role = loginBody.role

    for (const name of ACCOUNT_NAMES) {
      writeStorageState(accounts[name].storageStatePath, accounts[name].token)
    }

    const state: QaState = {
      runId,
      baseUrl: BASE_URL,
      generatedAt: new Date().toISOString(),
      password: fixturePassword,
      accounts,
    }
    writeFileSync(existingStatePath, JSON.stringify(state, null, 2))
    writeRuntime()
  } finally {
    await api.dispose()
  }
}
