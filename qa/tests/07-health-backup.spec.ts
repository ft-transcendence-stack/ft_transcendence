import { expect, test, compose, dbScalar } from './fixtures'

test.describe('Health checks, status page, automated backups and disaster recovery', () => {
  test('the status page and sidebar stay consistent through database and API outages and recover', async ({
    openAs,
    sessions,
  }) => {
    // Outage simulation intentionally produces failed network requests in the browser.
    sessions.allowIssue(/Failed to load resource|Failed to start the connection|WebSocket|SignalR/i)
    const { page } = await openAs('reader')
    const sidebar = page.getByRole('navigation', { name: 'Primary navigation' })
    const headingBlock = page.getByRole('heading', { name: 'System Health', exact: true }).locator('..')

    await page.goto('/health')
    await headingBlock.getByText('Healthy', { exact: true }).waitFor()
    await sidebar.getByLabel('Health status: Healthy').waitFor()

    try {
      // Database outage: liveness stays up, readiness returns 503, status becomes Degraded.
      compose(['stop', 'db'])
      const liveness = await page.request.get('/api/health')
      expect(liveness.status()).toBe(200)
      const readiness = await page.request.get('/api/health/ready')
      expect(readiness.status()).toBe(503)
      await page.getByRole('button', { name: 'Refresh Status' }).click()
      await headingBlock.getByText('Degraded', { exact: true }).waitFor()
      await sidebar.getByLabel('Health status: Degraded').waitFor({ timeout: 5000 })
      await page
        .getByRole('listitem')
        .filter({ hasText: 'PostgreSQL Database' })
        .getByText('Unhealthy', { exact: true })
        .waitFor()
    } finally {
      compose(['start', '--wait', '--wait-timeout', '30', 'db'], 45_000)
    }
    await page.getByRole('button', { name: 'Refresh Status' }).click()
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    await headingBlock.getByText('Healthy', { exact: true }).waitFor()

    try {
      // API outage: nginx cannot reach the backend, health probe fails and sidebar turns Unhealthy.
      compose(['stop', 'backend'])
      await page.getByRole('button', { name: 'Refresh Status' }).click()
      await page.getByText('Health probe failed').waitFor()
      await sidebar.getByLabel('Health status: Unhealthy').waitFor({ timeout: 10_000 })
      await headingBlock.getByText('Unhealthy', { exact: true }).waitFor()
      await expect(page.getByRole('listitem').filter({ hasText: 'API Server' })).toHaveCount(0)
    } finally {
      compose(['start', '--wait', '--wait-timeout', '30', 'backend'], 45_000)
    }
    // The 30-second auto-refresh may already have recovered the page while the API came back,
    // removing the error alert's Retry button before the click. Trigger a refresh when still in
    // error and always wait for the recovered status instead of depending on one exact control.
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    if (await retry.isVisible().catch(() => false)) {
      await retry.click({ timeout: 2000 }).catch(() => undefined)
    } else {
      await page
        .getByRole('button', { name: 'Refresh Status' })
        .click({ timeout: 2000 })
        .catch(() => undefined)
    }
    await headingBlock.getByText('Healthy', { exact: true }).waitFor({ timeout: 15_000 })
    await sidebar.getByLabel('Health status: Healthy').waitFor()
    await expect(page.getByText('Health probe failed')).toHaveCount(0)
  })

  test('the backup service creates a verifiable archive that restores into an isolated database', async () => {
    const backupOutput = compose(['exec', '-T', 'backup', 'database-backup'], 60_000)
    const match = /Backup saved: (\/backups\/onboardme-[0-9A-Za-z-]+\.dump)/.exec(backupOutput)
    expect(match, `backup output was: ${backupOutput}`).toBeTruthy()
    const archive = match![1]
    const listOutput = compose(
      ['exec', '-T', 'backup', 'pg_restore', '--list', archive],
      30_000,
    )
    expect(listOutput).toMatch(/TABLE DATA public users/i)

    const liveUsers = dbScalar('SELECT count(*) FROM users')
    const liveArticles = dbScalar('SELECT count(*) FROM articles')
    const liveAttachments = dbScalar('SELECT count(*) FROM file_attachments')
    expect(Number(liveUsers)).toBeGreaterThan(0)

    try {
      compose(['--profile', 'recovery', 'up', '-d', '--wait', 'restore-db'], 90_000)
      compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        'dropdb --if-exists -U "$POSTGRES_USER" onboardme_recovery && createdb -U "$POSTGRES_USER" onboardme_recovery',
      ])
      compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        `pg_restore -U "$POSTGRES_USER" -d onboardme_recovery --single-transaction --exit-on-error --no-owner --no-privileges '${archive}'`,
      ], 60_000)
      const restoredMigrations = compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        'psql -U "$POSTGRES_USER" -d onboardme_recovery -tAc \'SELECT count(*) FROM "__EFMigrationsHistory";\'',
      ]).trim()
      expect(Number(restoredMigrations)).toBeGreaterThan(0)
      const restoredUsers = compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        'psql -U "$POSTGRES_USER" -d onboardme_recovery -tAc \'SELECT count(*) FROM users;\'',
      ]).trim()
      const restoredArticles = compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        'psql -U "$POSTGRES_USER" -d onboardme_recovery -tAc \'SELECT count(*) FROM articles;\'',
      ]).trim()
      const restoredAttachments = compose([
        'exec',
        '-T',
        'restore-db',
        'sh',
        '-ec',
        'psql -U "$POSTGRES_USER" -d onboardme_recovery -tAc \'SELECT count(*) FROM file_attachments;\'',
      ]).trim()
      expect(restoredUsers).toBe(liveUsers)
      expect(restoredArticles).toBe(liveArticles)
      expect(restoredAttachments).toBe(liveAttachments)
    } finally {
      compose(['--profile', 'recovery', 'rm', '-f', '-s', 'restore-db'], 60_000)
    }
  })
})
