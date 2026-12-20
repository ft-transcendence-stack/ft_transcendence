import { expect, test, apiJson, newApi } from './fixtures'

interface Friend {
  friendshipId: number
  userId: number
  username: string
}

interface FriendRequest {
  requestId: number
  requesterId: number
  addresseeId: number
}

interface FriendRequests {
  incoming: FriendRequest[]
  outgoing: FriendRequest[]
}

interface ChatMessage {
  id: number
  senderId: number
  receiverId: number
  content: string
  isRead: boolean
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`
}

async function resetRelationship(
  token: string,
  myId: number,
  otherId: number,
): Promise<void> {
  const { api, dispose } = await newApi(token)
  try {
    const friends = await apiJson<Friend[]>(api, '/api/friends', { token })
    if (friends.some(friend => friend.userId === otherId)) {
      await apiJson(api, `/api/friends/${otherId}`, { method: 'DELETE', token, expectedStatus: 204 })
    }
    const requests = await apiJson<FriendRequests>(api, '/api/friends/requests', { token })
    for (const request of [...requests.incoming, ...requests.outgoing]) {
      const involvesOther = request.requesterId === otherId || request.addresseeId === otherId
      if (!involvesOther) continue
      if (request.addresseeId === myId) {
        await apiJson(api, `/api/friends/requests/${request.requestId}/decline`, {
          method: 'POST',
          token,
          expectedStatus: 204,
        })
      } else {
        await apiJson(api, `/api/friends/requests/${request.requestId}`, {
          method: 'DELETE',
          token,
          expectedStatus: 204,
        })
      }
    }
  } finally {
    await dispose()
  }
}

test.describe('Friends, presence, real-time chat and notifications', () => {
  test('two users become friends, see live presence, chat in real time and manage notifications', async ({
    openAs,
    accounts,
  }) => {
    const readerAccount = accounts.reader
    const peerAccount = accounts.peer
    await resetRelationship(readerAccount.token, readerAccount.id, peerAccount.id)

    const reader = await openAs('reader')
    const peer = await openAs('peer')
    await Promise.all([reader.page.goto('/friends'), peer.page.goto('/friends')])
    await expect(reader.page.getByText('LIVE', { exact: true }).first()).toBeVisible()
    await expect(peer.page.getByText('LIVE', { exact: true }).first()).toBeVisible()

    // Peer finds the reader and sends a friend request through the UI.
    await peer.page.getByRole('tab', { name: /Find Users/ }).click()
    const searchUsers = peer.page.getByLabel('Search users')
    await Promise.all([
      peer.page.waitForResponse(r => {
        const url = new URL(r.url())
        return url.pathname === '/api/users' && url.searchParams.get('query') === readerAccount.username
      }),
      searchUsers.fill(readerAccount.username),
    ])
    const discoverRow = peer.page
      .getByRole('listitem')
      .filter({ hasText: `@${readerAccount.username}` })
    await expect(discoverRow).toBeVisible()
    const [requestResponse] = await Promise.all([
      peer.page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/friends/requests/${readerAccount.id}` &&
          r.request().method() === 'POST',
      ),
      discoverRow.getByRole('button', { name: 'Add Friend' }).click(),
    ])
    expect(requestResponse.status()).toBe(201)
    await expect(discoverRow.getByRole('button', { name: 'Request Sent' })).toBeVisible()

    // Reader accepts the pending request from the Pending Requests tab.
    await reader.page.reload()
    await expect(reader.page.getByText('LIVE', { exact: true }).first()).toBeVisible()
    await reader.page.getByRole('tab', { name: /Pending Requests/ }).click()
    const incoming = reader.page.getByRole('tabpanel', { name: /Pending Requests/ })
    const incomingRow = incoming.getByRole('listitem').filter({ hasText: `@${peerAccount.username}` })
    await expect(incomingRow).toBeVisible()
    const [acceptResponse] = await Promise.all([
      reader.page.waitForResponse(
        r =>
          new URL(r.url()).pathname.startsWith('/api/friends/requests/') &&
          new URL(r.url()).pathname.endsWith('/accept') &&
          r.request().method() === 'POST',
      ),
      incomingRow.getByRole('button', { name: 'Accept' }).click(),
    ])
    expect(acceptResponse.status()).toBe(200)
    await expect(incomingRow).toHaveCount(0)

    // The friend appears online while the peer's session is open.
    await reader.page.reload()
    await reader.page.getByRole('tab', { name: /All Friends/ }).click()
    const friendRow = reader.page
      .getByRole('listitem')
      .filter({ hasText: `@${peerAccount.username}` })
    await expect(friendRow).toBeVisible()
    await expect(friendRow.getByText('Online', { exact: true })).toBeVisible()

    // Closing the peer session triggers a live offline transition, reopening makes them online again.
    await peer.context.close()
    await expect(friendRow.getByText('Offline', { exact: true })).toBeVisible({ timeout: 15_000 })
    const peerAgain = await openAs('peer')
    await peerAgain.page.goto('/friends')
    await expect(friendRow.getByText('Online', { exact: true })).toBeVisible({ timeout: 15_000 })

    // Reader opens the chat from the friend row and sends a message.
    await friendRow.getByRole('link', { name: 'Message' }).click()
    await reader.page.waitForURL(`**/chat?userId=${peerAccount.id}`)
    await expect(reader.page.getByRole('heading', { name: 'Messages' })).toBeVisible()
    await expect(reader.page.locator('[title="SignalR status: Connected"]')).toBeVisible()
    const suffix = uniqueSuffix()
    const outgoing = `Hello from reader ${suffix}`
    const readerComposer = reader.page.getByRole('textbox', { name: `Message ${peerAccount.username}` })
    await readerComposer.fill(outgoing)
    const [sendResponse] = await Promise.all([
      reader.page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/chat/messages/${peerAccount.id}` &&
          r.request().method() === 'POST',
      ),
      readerComposer.press('Enter'),
    ])
    expect(sendResponse.status()).toBe(201)
    await expect(reader.page.getByText(outgoing, { exact: true }).first()).toBeVisible()

    // Peer sees the conversation and opens it; the message becomes read in real time.
    await peerAgain.page.goto('/chat')
    const conversation = peerAgain.page.getByRole('button', { name: new RegExp(readerAccount.username) })
    await expect(conversation).toBeVisible()
    await conversation.click()
    await peerAgain.page.waitForURL(`**/chat?userId=${readerAccount.id}`)
    await expect(peerAgain.page.getByText(outgoing, { exact: true }).last()).toBeVisible()
    await expect
      .poll(
        async () => {
          const { api, dispose } = await newApi(readerAccount.token)
          try {
            const history = await apiJson<{ items: ChatMessage[] }>(
              api,
              `/api/chat/messages/${peerAccount.id}?page=1&pageSize=50`,
              { token: readerAccount.token },
            )
            return history.items.find(message => message.content === outgoing)?.isRead
          } finally {
            await dispose()
          }
        },
        { timeout: 15_000 },
      )
      .toBe(true)

    // Peer replies and reader receives it live without reloading.
    const reply = `Reply from peer ${suffix}`
    const peerComposer = peerAgain.page.getByRole('textbox', { name: `Message ${readerAccount.username}` })
    await peerComposer.fill(reply)
    const [replyResponse] = await Promise.all([
      peerAgain.page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/chat/messages/${readerAccount.id}` &&
          r.request().method() === 'POST',
      ),
      peerComposer.press('Enter'),
    ])
    expect(replyResponse.status()).toBe(201)
    await expect(reader.page.getByText(reply, { exact: true }).last()).toBeVisible()

    // Chat history persists across reload.
    await reader.page.reload()
    await expect(reader.page.getByText(outgoing, { exact: true }).first()).toBeVisible()
    await expect(reader.page.getByText(reply, { exact: true }).last()).toBeVisible()

    // Notification inbox: mark all read, then receive a live notification for a new message.
    const bell = peerAgain.page.getByRole('button', { name: /unread notifications/ })
    await expect(bell).not.toHaveAccessibleName('0 unread notifications')
    await bell.click()
    const popover = peerAgain.page.getByText('Notifications', { exact: true })
    await expect(popover).toBeVisible()
    await peerAgain.page.getByRole('button', { name: 'Mark all as read' }).click()
    await expect(bell).toHaveAccessibleName('0 unread notifications')
    await peerAgain.page.keyboard.press('Escape')
    await expect(popover).toBeHidden()

    const liveMessage = `Live notification ping ${suffix}`
    const { api: readerApi, dispose } = await newApi(readerAccount.token)
    try {
      await apiJson(readerApi, `/api/chat/messages/${peerAccount.id}`, {
        method: 'POST',
        token: readerAccount.token,
        data: { content: liveMessage },
        expectedStatus: 201,
      })
    } finally {
      await dispose()
    }
    await expect(bell).toHaveAccessibleName(/^[1-9]\d* unread notifications$/, { timeout: 15_000 })
    await peerAgain.page.reload()
    await expect(
      peerAgain.page.getByRole('button', { name: /^[1-9]\d* unread notifications$/ }),
    ).toBeVisible()

    // Clean up the friendship through the UI dialog (also keeps repeat runs deterministic).
    await reader.page.goto('/friends')
    const rowToRemove = reader.page
      .getByRole('listitem')
      .filter({ hasText: `@${peerAccount.username}` })
    await rowToRemove.getByRole('button', { name: 'Remove' }).click()
    const removeDialog = reader.page.getByRole('dialog', { name: 'Remove friend' })
    await expect(removeDialog).toBeVisible()
    const [removeResponse] = await Promise.all([
      reader.page.waitForResponse(
        r =>
          new URL(r.url()).pathname === `/api/friends/${peerAccount.id}` &&
          r.request().method() === 'DELETE',
      ),
      removeDialog.getByRole('button', { name: 'Remove', exact: true }).click(),
    ])
    expect(removeResponse.status()).toBe(204)
    await expect(rowToRemove).toHaveCount(0)
  })

  test('friends tabs support keyboard navigation and requests can be declined or cancelled', async ({
    openAs,
    accounts,
  }) => {
    const readerAccount = accounts.reader
    const peerAccount = accounts.peer
    await resetRelationship(readerAccount.token, readerAccount.id, peerAccount.id)

    // Peer sends a request directly through the API so the UI focuses on the inbox actions.
    const peerApi = await newApi(peerAccount.token)
    try {
      const request = await apiJson<{ requestId: number }>(
        peerApi.api,
        `/api/friends/requests/${readerAccount.id}`,
        { method: 'POST', token: peerAccount.token, expectedStatus: 201 },
      )
      const reader = await openAs('reader')
      await reader.page.goto('/friends')
      const tabs = reader.page.getByRole('tablist', { name: 'Friends sections' })
      const allFriends = tabs.getByRole('tab', { name: /All Friends/ })
      await allFriends.focus()
      await reader.page.keyboard.press('ArrowRight')
      const pending = tabs.getByRole('tab', { name: /Pending Requests/ })
      await expect(pending).toHaveAttribute('aria-selected', 'true')
      await expect(pending).toBeFocused()
      await reader.page.keyboard.press('End')
      await expect(tabs.getByRole('tab', { name: 'Find Users', selected: true })).toBeFocused()
      await reader.page.keyboard.press('ArrowRight')
      await expect(allFriends).toBeFocused()
      await reader.page.keyboard.press('ArrowLeft')
      await expect(tabs.getByRole('tab', { name: 'Find Users', selected: true })).toBeFocused()
      await pending.click()
      const panel = reader.page.getByRole('tabpanel', { name: /Pending Requests/ })
      await expect(panel).toBeVisible()
      const incomingRow = panel.getByRole('listitem').filter({ hasText: `@${peerAccount.username}` })
      await expect(incomingRow).toBeVisible()
      const [declined] = await Promise.all([
        reader.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/friends/requests/${request.requestId}/decline` &&
            r.request().method() === 'POST',
        ),
        incomingRow.getByRole('button', { name: 'Decline' }).click(),
      ])
      expect(declined.status()).toBe(204)
      await expect(incomingRow).toHaveCount(0)

      // Peer sends again and cancels the outgoing request from the UI.
      const second = await apiJson<{ requestId: number }>(
        peerApi.api,
        `/api/friends/requests/${readerAccount.id}`,
        { method: 'POST', token: peerAccount.token, expectedStatus: 201 },
      )
      const peer = await openAs('peer')
      await peer.page.goto('/friends')
      await peer.page.getByRole('tab', { name: /Pending Requests/ }).click()
      const outgoingPanel = peer.page.getByRole('tabpanel', { name: /Pending Requests/ })
      const outgoingRow = outgoingPanel
        .getByRole('listitem')
        .filter({ hasText: `@${readerAccount.username}` })
      await expect(outgoingRow).toBeVisible()
      const [cancelled] = await Promise.all([
        peer.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/friends/requests/${second.requestId}` &&
            r.request().method() === 'DELETE',
        ),
        outgoingRow.getByRole('button', { name: 'Cancel' }).click(),
      ])
      expect(cancelled.status()).toBe(204)
      await expect(outgoingRow).toHaveCount(0)
    } finally {
      await peerApi.dispose()
    }
  })

  test('live comments stream, edit and delete in real time and notify the author', async ({
    openAs,
    accounts,
  }) => {
    const suffix = uniqueSuffix()
    const admin = await newApi(accounts.admin.token)
    try {
      const category = await apiJson<{ id: number }>(admin.api, '/api/categories', {
        method: 'POST',
        token: accounts.admin.token,
        data: { name: `QA Live ${suffix}` },
        expectedStatus: 201,
      })
      const article = await apiJson<{ id: number }>(admin.api, '/api/articles', {
        method: 'POST',
        token: accounts.admin.token,
        data: {
          title: `QA Live Comments ${suffix}`,
          content: 'Live comments fixture content.',
          categoryId: category.id,
          status: 1,
        },
        expectedStatus: 201,
      })

      const author = await openAs('author')
      const reader = await openAs('reader')
      await Promise.all([
        author.page.goto(`/articles/${article.id}`),
        reader.page.goto(`/articles/${article.id}`),
      ])
      const authorPanel = author.page
        .getByRole('complementary', { name: 'Live Discussion' })
        .filter({ visible: true })
        .first()
      const readerPanel = reader.page
        .getByRole('complementary', { name: 'Live Discussion' })
        .filter({ visible: true })
        .first()
      await expect(authorPanel.getByText('Live', { exact: true })).toBeVisible()
      await expect(readerPanel.getByText('Live', { exact: true })).toBeVisible()

      // Clear existing notifications so the live notification assertion is deterministic.
      const authorBell = author.page.getByRole('button', { name: /unread notifications/ })
      await authorBell.click()
      const markAll = author.page.getByRole('button', { name: 'Mark all as read' })
      if (await markAll.isEnabled()) await markAll.click()
      await author.page.keyboard.press('Escape')

      // Author posts a comment; reader sees it live without reloading.
      const authorComment = `Author comment ${suffix}`
      await authorPanel.getByRole('textbox', { name: 'New comment' }).fill(authorComment)
      const [authorPost] = await Promise.all([
        author.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${article.id}/comments` &&
            r.request().method() === 'POST',
        ),
        authorPanel.getByRole('button', { name: 'Post', exact: true }).click(),
      ])
      expect(authorPost.status()).toBe(201)
      await expect(readerPanel.getByText(authorComment, { exact: true })).toBeVisible()

      // Reader replies; author receives it live and gets a live notification.
      const readerComment = `Reader live comment ${suffix}`
      await readerPanel.getByRole('textbox', { name: 'New comment' }).fill(readerComment)
      const [readerPost] = await Promise.all([
        reader.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/articles/${article.id}/comments` &&
            r.request().method() === 'POST',
        ),
        readerPanel.getByRole('button', { name: 'Post', exact: true }).click(),
      ])
      expect(readerPost.status()).toBe(201)
      await expect(authorPanel.getByText(readerComment, { exact: true })).toBeVisible()
      await expect(authorBell).toHaveAccessibleName(/^[1-9]\d* unread notifications$/, {
        timeout: 15_000,
      })

      // Reader edits their own comment; the author sees the edit live.
      const readerCommentRow = readerPanel
        .getByRole('listitem')
        .filter({ hasText: readerComment })
      await readerCommentRow.getByRole('button', { name: 'Edit comment' }).click()
      const editedComment = `Reader edited comment ${suffix}`
      await readerPanel.getByRole('textbox', { name: 'Edit comment body' }).fill(editedComment)
      const [editResponse] = await Promise.all([
        reader.page.waitForResponse(
          r =>
            new URL(r.url()).pathname.startsWith('/api/comments/') &&
            r.request().method() === 'PUT',
        ),
        readerPanel.getByRole('button', { name: 'Save', exact: true }).click(),
      ])
      expect(editResponse.status()).toBe(200)
      await expect(authorPanel.getByText(editedComment, { exact: true })).toBeVisible()
      await expect(authorPanel.getByText(readerComment, { exact: true })).toHaveCount(0)

      // Fetch the comment id to check authorization for non-owners.
      const comments = await apiJson<{ id: number; content: string; authorId: number }[]>(
        admin.api,
        `/api/articles/${article.id}/comments`,
      )
      const readerCommentDto = comments.find(comment => comment.content === editedComment)
      expect(readerCommentDto).toBeTruthy()
      const authorApi = await newApi(accounts.author.token)
      try {
        const forbiddenEdit = await authorApi.api.put(`/api/comments/${readerCommentDto!.id}`, {
          headers: { Authorization: `Bearer ${accounts.author.token}` },
          data: { content: 'not allowed' },
        })
        expect(forbiddenEdit.status()).toBe(403)
      } finally {
        await authorApi.dispose()
      }

      // Author (not admin, not the comment owner) sees no edit/delete controls for the reader's comment.
      const authorSeesReaderRow = authorPanel
        .getByRole('listitem')
        .filter({ hasText: editedComment })
      await expect(authorSeesReaderRow).toBeVisible()
      await expect(authorSeesReaderRow.getByRole('button', { name: 'Edit comment' })).toHaveCount(0)
      await expect(authorSeesReaderRow.getByRole('button', { name: 'Delete comment' })).toHaveCount(0)

      // Administrator deletes the reader's comment; it disappears live for both users.
      const adminSession = await openAs('admin')
      await adminSession.page.goto(`/articles/${article.id}`)
      const adminPanel = adminSession.page
        .getByRole('complementary', { name: 'Live Discussion' })
        .filter({ visible: true })
        .first()
      const adminRow = adminPanel.getByRole('listitem').filter({ hasText: editedComment })
      await expect(adminRow).toBeVisible()
      const [deleteResponse] = await Promise.all([
        adminSession.page.waitForResponse(
          r =>
            new URL(r.url()).pathname === `/api/comments/${readerCommentDto!.id}` &&
            r.request().method() === 'DELETE',
        ),
        adminRow.getByRole('button', { name: 'Delete comment' }).click(),
      ])
      expect(deleteResponse.status()).toBe(204)
      await expect(readerPanel.getByText(editedComment, { exact: true })).toHaveCount(0)
      await expect(authorPanel.getByText(editedComment, { exact: true })).toHaveCount(0)

      // Clean up the fixture article.
      await apiJson(admin.api, `/api/articles/${article.id}`, {
        method: 'DELETE',
        token: accounts.admin.token,
        expectedStatus: 204,
      })
    } finally {
      await admin.dispose()
    }
  })
})
