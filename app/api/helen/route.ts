import {
  completion,
  ENDPOINT,
  MODEL,
  SECOND_MODEL,
  limited,
  retrySeconds,
  validMessages,
} from '../../../lib/conversation.ts'
import { directReply, filteredResponse, spokenResponse } from '../../../lib/spoken.ts'
import { Quota, VisitorLimit } from '../../../lib/quota.ts'

const primary = new Quota()
const secondary = new Quota()
const visitors = new VisitorLimit()
const headers = { 'Cache-Control': 'no-store' }
function failure(status: number, retry?: number) {
  return Response.json(
    { error: status === 429 ? 'busy' : 'unavailable' },
    {
      status,
      headers: { ...headers, ...(retry ? { 'Retry-After': String(retry) } : {}) },
    },
  )
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (
    !origin ||
    !URL.canParse(origin) ||
    new URL(origin).host !== request.headers.get('host') ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  )
    return failure(403)
  const key = process.env.GROQ_API_KEY
  if (!key) return failure(502)
  const size = Number(request.headers.get('content-length'))
  if (!size || size > 6000 || !request.headers.get('content-type')?.startsWith('application/json'))
    return failure(400)
  const messages = await request.json().catch(() => null)
  if (!validMessages(messages)) return failure(400)

  // Choose capacity before the request. Never retry a failed turn against a second model.
  const visitor = process.env.VERCEL ? request.headers.get('x-real-ip') : null
  if (visitor) {
    const delay = visitors.reserve(visitor)
    if (delay) return failure(429, delay)
  }
  const direct = directReply(messages.at(-1)!.content)
  if (direct) return spokenResponse(direct)
  const wait = primary.reserve()
  const quota = wait ? secondary : primary
  if (wait) {
    const secondWait = secondary.reserve()
    if (secondWait) return failure(429, Math.min(wait, secondWait))
  }
  try {
    const result = await fetch(ENDPOINT, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(completion(messages, wait ? SECOND_MODEL : MODEL)),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(22000)]),
    })
    if (!result.ok || !result.body) {
      if (limited(result.status, await result.text())) {
        const retry = retrySeconds(result.headers.get('retry-after'))
        quota.pause(retry)
        return failure(429, retry)
      }
      return failure(502)
    }
    const remaining = result.headers.get('x-ratelimit-remaining-tokens')
    if (remaining !== null && Number(remaining) < 800) quota.pause(8)
    if (result.headers.get('x-ratelimit-remaining-requests') === '0') quota.pause(900)
    return filteredResponse(result.body, request.signal)
  } catch {
    return failure(502)
  }
}
