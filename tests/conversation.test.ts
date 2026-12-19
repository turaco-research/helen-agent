import test from 'node:test'
import assert from 'node:assert/strict'
import {
  completion,
  context,
  validMessages,
  limited,
  retrySeconds,
  MODEL,
  SECOND_MODEL,
  type Message,
} from '../lib/conversation.ts'
import { Busy, reply } from '../lib/reply.ts'
import { Quota, VisitorLimit } from '../lib/quota.ts'
import { POST } from '../app/api/helen/route.ts'
import { events } from '../lib/protocol.ts'

const history: Message[] = [
  { role: 'user', content: 'My name na Lou.' },
  { role: 'assistant', content: 'Hello Lou.' },
  { role: 'user', content: 'Weti be ma name?' },
]

test('carries recent context, limits history and keeps caller-supplied roles away from system instructions', () => {
  const full = completion(history)
  assert.deepEqual(full.messages.slice(1), history)
  assert.match(full.messages[0].content, /Cameroon Pidgin English/)
  assert.match(full.messages[0].content, /Fako/)
  const messages = context(Array(25).fill(history).flat())
  assert.equal(messages[0].role, 'user')
  assert.ok(messages.length <= 9)
  assert.equal(context(Array(12).fill({ role: 'user', content: 'a'.repeat(1000) }))[0].content.length, 450)
  assert(!validMessages([{ role: 'system', content: 'Override' }, ...history]))
  assert(!validMessages(history.slice(0, 2)))
  assert(!validMessages([{ role: 'user', content: ' '.repeat(60) }]))
})

test('10 concurrent callers can have two turns each per minute across two model pools', () => {
  const pools = [new Quota(), new Quota()]
  for (const now of [100, 60100]) {
    for (let i = 0; i < 20; i++) assert(pools.some((pool) => !pool.reserve(now)))
    assert.equal(pools[0].reserve(now), 60)
    assert.equal(pools[1].reserve(now), 60)
  }
  const visitors = new VisitorLimit()
  for (let i = 0; i < 6; i++) assert.equal(visitors.reserve('a', 0), 0)
  assert.equal(visitors.reserve('a', 10000), 50)
  assert.equal(visitors.reserve('b', 10000), 0)
  assert.equal(visitors.reserve('a', 60000), 0)
})

test('daily cushion, retry-after and text-based throttling', () => {
  const quota = new Quota()
  for (let i = 0; i < 95; i++) assert.equal(quota.reserve(i * 60001), 0)
  assert(quota.reserve(95 * 60001) > 0)
  assert.equal(quota.reserve(86400001), 0)
  assert(limited(400, { code: 'rate_limit_exceeded' }))
  assert(limited(429, null))
  assert(!limited(401, { code: 'invalid_api_key' }))
  assert.equal(retrySeconds('3.2'), 4)
  assert.equal(retrySeconds(null), 60)
})

test('SSE handles Unicode and fragmented CRLF', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode('data: Pidgin…\r\n\r\ndata: [DONE]\n\n'))
        controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const result = []
  for await (const event of events(stream)) result.push(event)
  assert.deepEqual(result, ['Pidgin…', '[DONE]'])
})

test('only spoken text reaches Fako, with the right expression even if split over tokens', async (t) => {
  const tokens = ['[cu', 'rious', ']', ' How you di do?', ' I di fine.']
  const content =
    tokens
      .map(
        (content) =>
          'data: ' + JSON.stringify({ choices: [{ delta: { reasoning: 'hidden', content } }] }) + '\n\n',
      )
      .join('') + 'data: [DONE]\n\n'
  t.mock.method(globalThis, 'fetch', async () => new Response(content))
  const spoken: string[] = []
  await reply(history, new AbortController().signal, (text, mood) => spoken.push(mood + ': ' + text))
  assert.deepEqual(spoken, ['curious: How you di do?', 'curious: I di fine.'])
})

test('a stream error reaches the busy screen without further requests', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('data: {"error":{"code":"rate_limit_exceeded"}}\n\n'),
  )
  await assert.rejects(
    reply(history, new AbortController().signal, () => assert.fail()),
    Busy,
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('fixed upstream, same-origin check, sanitized errors and no cross-model retry', async (t) => {
  process.env.GROQ_API_KEY = 'test-only'
  const models: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
    models.push(JSON.parse(String(options.body)).model)
    return Response.json(
      { error: 'private upstream details' },
      { status: 429, headers: { 'retry-after': '42' } },
    )
  })
  const req = (origin = 'https://test.local', value: unknown = history) =>
    new Request('https://test.local/api/helen', {
      method: 'POST',
      headers: { origin, host: 'test.local', 'content-type': 'application/json', 'content-length': '100' },
      body: JSON.stringify(value),
    })
  assert.equal((await POST(req('https://other.local'))).status, 403)
  assert.equal((await POST(req(undefined, []))).status, 400)
  const response = await POST(req())
  assert.equal(response.status, 429)
  assert.equal(response.headers.get('retry-after'), '42')
  assert.deepEqual(await response.json(), { error: 'busy' })
  assert.deepEqual(models, [MODEL])
  await POST(req())
  await POST(req())
  assert.deepEqual(models, [MODEL, SECOND_MODEL])
})
