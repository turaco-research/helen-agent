import type { Message } from './conversation.ts'

const key = 'turaco.helen.history.v1'
export type SavedMessage = Message & { callId?: number; topic?: string }
export function restore(): SavedMessage[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(data))
      return data
        .filter((m) => (m?.role === 'assistant' || m?.role === 'user') && typeof m.content === 'string')
        .slice(-60)
  } catch {
    /* Private browsing can block storage. */
  }
  return []
}

export function remember(messages: SavedMessage[]) {
  try {
    if (messages.length) localStorage.setItem(key, JSON.stringify(messages.slice(-60)))
    else localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
