import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  test as base,
  expect,
  request,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import type { AccountName, QaAccount, QaState } from '../global-setup'

const qaDir = path.dirname(fileURLToPath(import.meta.url))
const stateDir = path.resolve(qaDir, '..', '.state')

export const BASE_URL = process.env.QA_BASE_URL ?? 'https://localhost:8443'

export function loadState(): QaState {
  return JSON.parse(readFileSync(path.join(stateDir, 'accounts.json'), 'utf8')) as QaState
}

export function saveAccount(account: QaAccount): void {
  const state = loadState()
  state.accounts[account.name] = account
  writeFileSync(path.join(stateDir, 'accounts.json'), JSON.stringify(state, null, 2))
  writeFileSync(
    account.storageStatePath,
    JSON.stringify(
      {
        cookies: [],
        origins: [
          {
            origin: state.baseUrl,
            localStorage: [{ name: 'onboardme_access_token', value: account.token }],
          },
        ],
      },
      null,
      2,
    ),
  )
}

export interface Session {
  context: BrowserContext
  page: Page
  label: string
}

/**
 * Opens browser contexts for a test. Every page is watched for console
 * warnings/errors and uncaught page errors; any finding fails the test during
 * fixture teardown (the subject forbids JS console warnings/errors).
 */
export class SessionManager {
  private sessions: Session[] = []
  private issues: string[] = []
  private allowedPatterns: RegExp[] = []

  constructor(private browser: Browser) {}

  /** Allow a specific console message that a test intentionally triggers (e.g. a 401 login check). */
  allowIssue(pattern: RegExp): void {
    this.allowedPatterns.push(pattern)
  }

  async open(
    account: QaAccount | null,
    options: {
      label?: string
      viewport?: { width: number; height: number }
      storageState?: string
    } = {},
  ): Promise<Session> {
    const context = await this.browser.newContext({
      baseURL: BASE_URL,
      ignoreHTTPSErrors: true,
      storageState: options.storageState ?? account?.storageStatePath,
      viewport: options.viewport ?? { width: 1440, height: 900 },
    })
    const page = await context.newPage()
    const label = options.label ?? account?.name ?? 'guest'
    const watch = (target: Page, tag: string) => {
      target.on('console', message => {
        const type = message.type()
        if (type === 'warning' || type === 'error') {
          this.issues.push(`[${tag}] console.${type}: ${message.text()}`)
        }
      })
      target.on('pageerror', error => {
        this.issues.push(`[${tag}] pageerror: ${error.message}`)
      })
    }
    watch(page, label)
    context.on('page', newPage => watch(newPage, `${label}:popup`))
    const session = { context, page, label }
    this.sessions.push(session)
    return session
  }

  async closeAll(): Promise<void> {
    await Promise.allSettled(this.sessions.map(session => session.context.close()))
    this.sessions = []
  }

  get collectedIssues(): string[] {
    return this.issues.filter(issue => !this.allowedPatterns.some(pattern => pattern.test(issue)))
  }
}

interface Fixtures {
  accounts: Record<string, QaAccount>
  sessions: SessionManager
  openAs: (name: AccountName | 'registered', options?: { viewport?: { width: number; height: number } }) => Promise<Session>
  guest: (options?: { viewport?: { width: number; height: number } }) => Promise<Session>
}

export const test = base.extend<Fixtures>({
  accounts: async ({}, use) => {
    await use(loadState().accounts)
  },

  sessions: async ({ browser }, use) => {
    const manager = new SessionManager(browser)
    await use(manager)
    await manager.closeAll()
    expect(
      manager.collectedIssues,
      'Browser console must have no warnings/errors and no uncaught page errors',
    ).toEqual([])
  },

  openAs: async ({ sessions, accounts }, use) => {
    await use(async (name, options) => {
      const account = accounts[name]
      if (!account) throw new Error(`Unknown QA account: ${name}`)
      // Registered accounts are created at runtime; reload state when needed.
      if (!account.storageStatePath) throw new Error(`Account ${name} has no storage state`)
      return sessions.open(account, { label: name, ...options })
    })
  },

  guest: async ({ sessions }, use) => {
    await use(async options => sessions.open(null, { label: 'guest', ...options }))
  },
})

export { expect }

export async function newApi(
  token?: string,
): Promise<{ api: APIRequestContext; dispose: () => Promise<void> }> {
  const api = await request.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    timeout: 20_000,
    extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {},
  })
  return { api, dispose: () => api.dispose() }
}

export async function apiJson<T>(
  api: APIRequestContext,
  path: string,
  options: {
    method?: string
    token?: string
    data?: unknown
    headers?: Record<string, string>
    expectedStatus?: number
  } = {},
): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  const response = await api.fetch(path, {
    method: options.method ?? 'GET',
    headers,
    data: options.data,
  })
  const status = response.status()
  const expected = options.expectedStatus
  if (expected !== undefined) {
    expect(status, `${options.method ?? 'GET'} ${path}: ${await response.text().catch(() => '')}`).toBe(
      expected,
    )
  }
  if (status === 204) return undefined as T
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}

const qaRoot = path.resolve(qaDir, '..')
export const repoRoot = path.resolve(qaRoot, '..')

/** Runs docker compose in the repository root and returns stdout. */
export function compose(args: string[], timeout = 45_000): string {
  const result = execFileSync('docker', ['compose', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout,
    env: { ...process.env, COMPOSE_ANSI: 'never' },
  })
  return result
}

/** Executes a single-value SQL query through the db container (trusted local socket). */
export function dbScalar(sql: string): string {
  return compose(['exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'onboardme_db', '-tAc', sql], 20_000).trim()
}

/** SQL string literal escaping for test-generated fixture values. */
export function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/** Sends an auth request, waiting out the 10/min/IP auth rate limit if needed. */
export async function authRequest(
  api: APIRequestContext,
  path: string,
  data: unknown,
  expectedStatus: number,
): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await api.post(path, { data })
    if (response.status() === 429 && attempt === 0) {
      const retryAfter = Number(response.headers()['retry-after'] ?? '5')
      await new Promise(resolve => setTimeout(resolve, (Math.min(Math.max(retryAfter, 1), 65) + 1) * 1000))
      continue
    }
    const body = await response.text().catch(() => '')
    expect(response.status(), `POST ${path} -> ${body}`).toBe(expectedStatus)
    return
  }
}
