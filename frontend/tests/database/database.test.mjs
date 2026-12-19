import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createComposeStack } from '../environment/compose-stack.mjs'

const stack = createComposeStack({ backupEveryMinute: true })
const { compose, register, request } = stack
before(stack.start, { timeout: 340_000 })
after(stack.stop)

function sql(statement) {
  return compose([
    'exec', '-T', 'db', 'psql', '-X', '-U', 'postgres', '-d', 'onboardme_test',
    '--quiet', '--no-align', '--tuples-only', '--set', 'ON_ERROR_STOP=1',
  ], 30_000, statement)
}

test('a fresh database applies every checked-in EF migration', () => {
  const directory = new URL('../../../backend/src/OnBoardMe.Infrastructure/Migrations/', import.meta.url)
  const expected = readdirSync(directory)
    .filter(name => /^\d{14}_.+\.cs$/.test(name) && !name.endsWith('.Designer.cs'))
    .map(name => name.slice(0, -3))
    .sort()
  assert.ok(expected.length > 0)
  const actual = sql('SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY "MigrationId";')
  assert.deepEqual(actual.split(/\r?\n/), expected)
})

test('PostgreSQL blocks duplicate friendship pairs even in reverse order', async () => {
  const sender = await register('dbrequester')
  const receiver = await register('dbaddressee')
  await request(`/api/friends/requests/${receiver.id}`, { method: 'POST', status: 201, token: sender.token })

  assert.throws(() => sql(`
    BEGIN;
    INSERT INTO friendships ("RequesterId", "AddresseeId", "Status", "CreatedAtUtc")
    VALUES (${receiver.id}, ${sender.id}, 0, now());
    ROLLBACK;
  `), /duplicate key value violates unique constraint "IX_friendships_UserPair"/)
  assert.equal(sql(`
    SELECT count(*) FROM friendships
    WHERE ("RequesterId" = ${sender.id} AND "AddresseeId" = ${receiver.id})
       OR ("RequesterId" = ${receiver.id} AND "AddresseeId" = ${sender.id});
  `), '1')
})

test('comments require an article and are deleted when that article is deleted', async () => {
  const author = await register('dbcommentauthor')
  const draft = await (await request('/api/articles', {
    method: 'POST', status: 201, token: author.token,
    body: { title: 'Database cascade fixture', content: 'Draft contents', category: 'Testing' },
  })).json()
  const comment = await (await request(`/api/articles/${draft.id}/comments`, {
    method: 'POST', status: 201, token: author.token, body: { content: 'Database comment fixture' },
  })).json()

  assert.throws(() => sql(`
    BEGIN;
    UPDATE comments SET "ArticleId" = -1 WHERE "Id" = ${comment.id};
    ROLLBACK;
  `), /violates foreign key constraint "FK_comments_articles_ArticleId"/)
  assert.equal(sql(`SELECT count(*) FROM comments WHERE "ArticleId" = ${draft.id};`), '1')
  assert.equal(sql(`
    BEGIN;
    DELETE FROM articles WHERE "Id" = ${draft.id};
    SELECT count(*) FROM comments WHERE "ArticleId" = ${draft.id};
    ROLLBACK;
  `), '0')
  assert.equal(sql(`SELECT count(*) FROM comments WHERE "ArticleId" = ${draft.id};`), '1')
})

test('API writes survive a full database container replacement using the same volume', async () => {
  const account = await register('dbpersistent')
  compose(['rm', '--stop', '--force', 'db'], 45_000)
  compose(['up', '-d', '--wait', '--wait-timeout', '45', 'db'], 60_000)

  assert.equal(sql(`SELECT "Username" FROM users WHERE "Id" = ${account.id};`), 'dbpersistent')
  const profile = await (await request('/api/auth/me', { token: account.token })).json()
  assert.equal(profile.username, 'dbpersistent')
})

test('a scheduled backup restores users, articles and attachment bytes into isolated PostgreSQL', { timeout: 150_000 }, async () => {
  compose(['stop', 'backup'])
  const author = await register('dbrestoreauthor')
  const article = await (await request('/api/articles', {
    method: 'POST', status: 201, token: author.token,
    body: { title: 'Recovery fixture', content: 'Contents restored from backup.', category: 'Testing' },
  })).json()
  const content = 'Attachment bytes restored from backup.'
  const file = new FormData()
  file.append('file', new Blob([content], { type: 'text/plain' }), 'recovery.txt')
  await request(`/api/articles/${article.id}/attachments`, {
    method: 'POST', status: 201, token: author.token, body: file,
  })

  compose(['--profile', 'recovery', 'up', '-d', '--wait', '--wait-timeout', '30', 'restore-db'], 45_000)
  compose(['exec', '-T', 'restore-db', 'touch', '/tmp/recovery-fixture-ready'])
  compose(['start', 'backup'])
  const archive = compose(['exec', '-T', 'restore-db', 'sh', '-ec', `
    for attempt in $(seq 1 75); do
      archive=$(find /backups -maxdepth 1 -name 'onboardme-*.dump' -newer /tmp/recovery-fixture-ready | head -n 1)
      if [ -n "$archive" ]; then
        printf '%s\\n' "$archive"
        exit 0
      fi
      sleep 1
    done
    echo 'No scheduled backup appeared after creating the recovery fixture.' >&2
    exit 1
  `], 85_000)
  assert.match(archive, /^\/backups\/onboardme-\d{8}T\d{6}Z-[A-Za-z0-9]+\.dump$/)

  compose(['exec', '-T', 'restore-db', 'createdb', '-U', 'postgres', 'onboardme_recovery'])
  compose(['exec', '-T', 'restore-db', 'pg_restore', '-U', 'postgres', '-d', 'onboardme_recovery',
    '--single-transaction', '--exit-on-error', '--no-owner', '--no-privileges', archive])
  const restored = compose([
    'exec', '-T', 'restore-db', 'psql', '-X', '-U', 'postgres', '-d', 'onboardme_recovery',
    '--quiet', '--no-align', '--tuples-only', '--set', 'ON_ERROR_STOP=1',
  ], 30_000, `
    SELECT u."Username", a."Title", a."Content", f."OriginalFileName", encode(f."Content", 'hex')
    FROM users u
    JOIN articles a ON a."AuthorId" = u."Id"
    JOIN file_attachments f ON f."ArticleId" = a."Id"
    WHERE u."Id" = ${author.id} AND a."Id" = ${article.id};
  `)
  assert.equal(restored, [
    'dbrestoreauthor', 'Recovery fixture', 'Contents restored from backup.', 'recovery.txt',
    Buffer.from(content).toString('hex'),
  ].join('|'))
})

test('a failed dump preserves archives and retention only prunes old backups after success', () => {
  const backupExec = ['exec', '-T', 'backup']
  const expired = '/backups/onboardme-expired-test.dump'
  const unrelated = '/backups/unrelated-test.dump'
  compose([...backupExec, 'touch', '-t', '200001010000', expired, unrelated])
  const before = compose([...backupExec, 'ls', '-A', '/backups'])
  assert.throws(() => compose([...backupExec, 'env', 'PGDATABASE=nonexistent_backup_test', 'database-backup']),
    /database "nonexistent_backup_test" does not exist/)
  assert.equal(compose([...backupExec, 'ls', '-A', '/backups']), before)
  const output = compose([...backupExec, 'database-backup'])
  const archive = output.replace(/^Backup saved: /, '')
  assert.match(archive, /^\/backups\/onboardme-\d{8}T\d{6}Z-[A-Za-z0-9]+\.dump$/)
  compose([...backupExec, 'pg_restore', '--list', archive])
  compose([...backupExec, 'sh', '-ec', 'test ! -e "$1" && test -f "$2"', 'sh', expired, unrelated])
})
