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
