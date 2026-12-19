import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VoiceActivity } from '../lib/vad.ts'
import { speechChunks } from '../lib/protocol.ts'
import { StreamPlayer } from '../lib/stream-player.ts'

test('speech detection rejects clicks, interrupts sustained speech and waits through natural pauses', () => {
  const vad = new VoiceActivity()
  assert.equal(vad.process(0.2, 20), undefined)
  assert.equal(vad.process(0.001, 100), undefined)
  assert.equal(vad.process(0.04, 100), undefined)
  assert.equal(vad.process(0.04, 40), 'start')
  assert.equal(vad.process(0.001, 400), undefined)
  assert.equal(vad.process(0.04, 100), undefined)
  assert.equal(vad.process(0.001, 699), undefined)
  assert.equal(vad.process(0.001, 1), 'end')
  assert.equal(vad.active, false)
})
test('microphone capture is bounded even when the caller never pauses and reset discards a muted utterance', () => {
  const vad = new VoiceActivity()
  vad.process(0.05, 140)
  assert.equal(vad.process(0.05, 20000), 'end')
  vad.process(0.05, 140)
  vad.reset()
  assert.equal(vad.active, false)
  assert.equal(vad.process(0.001, 800), undefined)
})
test('streaming clauses are available before the full response and long unpunctuated text stays bounded', () => {
  const first = speechChunks('I dey fine, thank you. How you')
  assert.deepEqual(first.chunks, ['I dey fine, thank you.'])
  assert.equal(first.rest, 'How you')
  const long = speechChunks('word '.repeat(80), true)
  assert.ok(long.chunks.every((chunk) => chunk.length <= 130))
  assert.equal(long.chunks.join(' '), 'word '.repeat(80).trim())
})
test('short greeting punctuation does not prevent a later sentence from streaming', () => {
  assert.deepEqual(speechChunks('Hello! I dey fine today. How you').chunks, ['Hello!', 'I dey fine today.'])
})
test('PCM playback starts before generation completes and interruption clears every scheduled source', () => {
  const started: number[] = []
  let stopped = 0
  let disconnected = 0
  const context = {
    currentTime: 1,
    createAnalyser: () => ({ connect() {} }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => ({
      duration: length / sampleRate,
      copyToChannel() {},
    }),
    createBufferSource: () => ({
      buffer: null,
      connect() {},
      disconnect() {
        disconnected++
      },
      start(time: number) {
        started.push(time)
      },
      stop() {
        stopped++
      },
      onended: null,
    }),
    destination: {},
  }
  const player = new StreamPlayer(context as unknown as AudioContext)
  player.enqueue(new Float32Array(1920), 24000)
  player.enqueue(new Float32Array(1920), 24000)
  assert.equal(started.length, 2)
  assert.ok(Math.abs(started[1] - started[0] - 0.08) < 1e-6)
  assert.ok(player.queuedSeconds > 0.15)
  player.stop()
  assert.equal(stopped, 2)
  assert.equal(disconnected, 2)
  assert.equal(player.queuedSeconds, 0)
})
