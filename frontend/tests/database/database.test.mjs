import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createComposeStack } from '../environment/compose-stack.mjs'

const stack = createComposeStack()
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
