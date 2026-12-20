import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelResponse } from '../workers/asr-assets.ts'

const url = new URL('https://example.test/models/v3/onnx/encoder.onnx')
const parts = [
  { file: 'encoder.onnx.part0', bytes: 2 },
  { file: 'encoder.onnx.part1', bytes: 3 },
]

test('browser reassembles V3 parts in manifest order as one cacheable response', async () => {
  const calls: string[] = []
  const response = modelResponse(url, parts, async (input) => {
    calls.push(String(input))
    return new Response(calls.length === 1 ? 'ab' : 'cde')
  })
  assert.equal(response.headers.get('Content-Length'), '5')
  assert.equal(await response.text(), 'abcde')
  assert.deepEqual(calls, [url.href + '.part0', url.href + '.part1'])
})

test('incomplete V3 downloads fail before a broken model can be cached', async () => {
  for (const invalid of [new Response(null, { status: 404 }), new Response('x'), new Response('too long')]) {
    const response = modelResponse(url, parts, async () => invalid)
    await assert.rejects(response.arrayBuffer(), /transcription model part/)
  }
})

test('checking graph size does not start a duplicate download', async () => {
  let requests = 0
  const probe = modelResponse(url, parts, async () => {
    requests++
    return new Response('ab')
  })
  assert.equal(probe.headers.get('Content-Length'), '5')
  await probe.body!.cancel()
  assert.equal(requests, 0)
})

test('cancelling a partial graph stops the active fetch and does not request another part', async () => {
  let signal: AbortSignal | undefined
  let requests = 0
  const response = modelResponse(url, parts, async (_, init) => {
    requests++
    signal = init?.signal ?? undefined
    return new Response('ab')
  })
  const reader = response.body!.getReader()
  await reader.read()
  await reader.cancel()
  assert.ok(signal?.aborted)
  assert.equal(requests, 1)
})
