export const FOCUS_ARTICLE_SEARCH_EVENT = 'onboardme:focus-article-search'
export const CHAT_UNREAD_CHANGED_EVENT = 'onboardme:chat-unread-changed'
export const FRIENDS_CHANGED_EVENT = 'onboardme:friends-changed'
export const ARTICLES_CHANGED_EVENT = 'onboardme:articles-changed'

export function emitWorkspaceEvent(name: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(name))
  }
}
