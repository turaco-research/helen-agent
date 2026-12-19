import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { buildSync } from 'esbuild'

test('pause overlaps recognition, resumed speech replaces the draft before confirmation', () => {
  const events: { type: string; pcm: Float32Array }[] = []
  const code = buildSync({ entryPoints: ['workers/capture.ts'], bundle: true, write: false }).outputFiles[0]
    .text
  const sandbox: Record<string, unknown> = {
    sampleRate: 16000,
    AudioWorkletProcessor: class {
      port = { postMessage: (data: (typeof events)[number]) => events.push(structuredClone(data)) }
    },
    registerProcessor: (name: string, processor: unknown) => {
      sandbox.Processor = processor
    },
  }
  const capture = runInNewContext(code + '\nnew Processor()', sandbox)
  capture.port.onmessage({ data: { enabled: true } })
  function feed(ms: number, level: number) {
    for (let i = 0; i < ms; i += 10) capture.process([[new Float32Array(160).fill(level)]])
  }
  feed(600, 0.1)
  feed(200, 0)
  assert.deepEqual(
    events.map((e) => e.type),
    ['start', 'partial'],
  )
  feed(400, 0.1)
  feed(690, 0)
  assert.deepEqual(
    events.map((e) => e.type),
    ['start', 'partial', 'partial'],
  )
  feed(10, 0)
  assert.equal(events[3].type, 'final')
  assert.ok(events[2].pcm.length > events[1].pcm.length)
  assert.deepEqual(events[3].pcm, events[2].pcm)
})
