import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchFriendRequests } from '@/api/friendsApi'
import { fetchMessages, sendMessage } from '@/api/chatApi'
import { fetchNotifications, markNotificationRead } from '@/api/notificationsApi'
import { fetchArticles, publishArticle } from '@/api/articlesApi'
import { parseAndValidateImportFile, submitBulkImport } from '@/api/importExportApi'

afterEach(() => vi.unstubAllGlobals())

function stubFetch(payload: unknown, status = 200) {
  const fetch = vi.fn().mockResolvedValue(
    status === 204 ? new Response(null, { status }) : Response.json(payload, { status }),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const article = {
  id: 9,
  title: 'Fixture article',
  content: 'Full content',
  category: 'Testing',
  categoryId: 2,
  authorId: 3,
  authorUsername: 'member',
  status: 1,
  createdAtUtc: '2026-01-01T00:00:00Z',
  commentCount: 0,
}

describe('article API adapters', () => {
  it('sends search filters to the paginated API and maps numeric IDs and statuses', async () => {
    const fetch = stubFetch({ items: [article], totalCount: 1, page: 1, pageSize: 10, totalPages: 1 })
    const result = await fetchArticles({ q: 'fixture phrase', categoryId: '2', sortBy: 'title', sortOrder: 'desc' })

    const request = new URL(fetch.mock.calls[0][0], 'http://localhost')
    expect(request.pathname).toBe('/api/articles/search')
    expect(Object.fromEntries(request.searchParams)).toEqual({
      query: 'fixture phrase', categoryId: '2', sortBy: 'title', sortOrder: 'desc',
    })
    expect(result.items[0]).toMatchObject({ category: { id: '2', label: 'Testing' }, status: 'Published' })
  })

  it('publishes through the status endpoint with a numeric enum', async () => {
    const fetch = stubFetch(article)
    await publishArticle(9)

    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/articles\/9\/status$/), expect.objectContaining({
      method: 'PATCH', body: '{"status":1}',
    }))
  })
})

describe('friends, chat and inbox API adapters', () => {
  it('flattens incoming and outgoing requests using the other user as the peer', async () => {
    const request = {
      requestId: 5, requesterId: 10, requesterUsername: 'sender', requesterAvatarUrl: null,
      addresseeId: 11, addresseeUsername: 'recipient', addresseeAvatarUrl: null, status: 0,
      createdAtUtc: '2026-01-01T00:00:00Z',
    }
    stubFetch({ incoming: [request], outgoing: [{ ...request, requestId: 6 }] })

    expect(await fetchFriendRequests()).toMatchObject([
      { id: 5, direction: 'incoming', user: { id: 10, displayName: 'sender' }, status: 'Pending' },
      { id: 6, direction: 'outgoing', user: { id: 11, displayName: 'recipient' }, status: 'Pending' },
    ])
  })

  it('unwraps chat history and addresses sends by partner ID', async () => {
    const message = { id: 4, senderId: 10, receiverId: 11, content: 'Hello' }
    stubFetch({ items: [message] })
    expect(await fetchMessages(11)).toEqual([message])

    const fetch = stubFetch(message, 201)
    expect(await sendMessage(11, ' Hello ')).toEqual(message)
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/chat\/messages\/11$/), expect.objectContaining({
      method: 'POST', body: '{"content":"Hello"}',
    }))
  })

  it('unwraps inbox items and persists read state with PATCH', async () => {
    stubFetch({ items: [{ id: 27, type: 17, isRead: false, message: 'New chat message', relatedEntityType: 'chat' }] })
    expect(await fetchNotifications()).toMatchObject([{ id: '27', type: 'chat', read: false, relatedEntityType: 'Chat' }])

    const fetch = stubFetch({}, 204)
    await markNotificationRead('27')
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/notifications\/27\/read$/), expect.objectContaining({
      method: 'PATCH',
    }))
  })
})

describe('article transfers', () => {
  it('keeps multiline CSV content and submits a multipart JSON batch', async () => {
    const file = new File([
      'Title,Content,Category,Tags,Status\r\n"Article","first line\nsecond line","Testing","[""tag""]",Draft\r\n',
    ], 'articles.csv', { type: 'text/csv' })
    const report = await parseAndValidateImportFile(file)
    expect(report.rejectedRows).toEqual([])
    expect(report.validRows).toMatchObject([{ title: 'Article', content: 'first line\nsecond line', tags: ['tag'] }])

    const fetch = stubFetch({ importedCount: 1, alreadyImported: false })
    await submitBulkImport(report.validRows)
    const [url, options] = fetch.mock.calls[0]

    expect(url).toMatch(/\/api\/data\/articles\/import$/)
    expect(options.method).toBe('POST')
    expect(options.headers).not.toHaveProperty('Content-Type')
    expect(JSON.parse(await options.body.get('file').text())).toEqual([
      { title: 'Article', content: 'first line\nsecond line', category: 'Testing', tags: ['tag'], status: 0 },
    ])
  })
})
