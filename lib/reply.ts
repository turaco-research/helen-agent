import { context, limited, retrySeconds, type Message } from './conversation.ts'
import { events, speechChunks } from './protocol.ts'

import { moods, type Mood } from './conversation.ts'
export type { Mood }

export class Busy extends Error {
  seconds: number
  constructor(seconds: number) {
    super('Busy')
    this.seconds = seconds
  }
}

export async function reply(
  history: Message[],
  signal: AbortSignal,
  speak: (text: string, mood: Mood, topic?: string) => void,
) {
  const request = await fetch('/api/helen', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(context(history)),
  })
  if (!request.ok || !request.body) {
    if (limited(request.status, await request.text()))
      throw new Busy(retrySeconds(request.headers.get('retry-after')))
    throw new Error('Unavailable')
  }

  let pending = '',
    delivered = false
  let mood: Mood = 'warm'
  function deliver(line: string) {
    const tag = line.match(/^\s*\[([a-z]+)\]/i)
    if (tag) mood = moods.find((m) => m === tag[1].toLowerCase()) ?? 'warm'
    const text = line.replace(/\[[^\]]*\]/g, '').trim()
    if (!text) return
    const topic = line.match(/\[((?:ASK|PLAN) [\p{L} -]{1,45})\]/iu)?.[1]
    speak(text, mood, topic)
    delivered = true
  }
  for await (const event of events(request.body, signal)) {
    if (event === '[DONE]') continue
    const data = JSON.parse(event)
    if (data.error) {
      if (limited(0, data.error)) throw new Busy(60)
      throw new Error('Interrupted')
    }
    const token = data.choices?.[0]?.delta?.content
    if (typeof token !== 'string' || !token) continue
    pending += token
    const part = speechChunks(pending)
    pending = part.rest
    for (const text of part.chunks) deliver(text)
  }
  deliver(pending)
  if (!delivered) throw new Error('Empty reply')
}
