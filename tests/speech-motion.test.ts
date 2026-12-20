import test from 'node:test'
import assert from 'node:assert/strict'
import { ACCENT_NAMES } from 'visi-react'
import { moods } from '../lib/conversation.ts'
import { SpeechMotion } from '../lib/speech-motion.ts'
import { StreamPlayer } from '../lib/stream-player.ts'

test('silence, sustained vowels and closely spaced syllables do not repeat accents', () => {
  const motion = new SpeechMotion()
  const sample = (ms: number, rms: number) => motion.sample(ms, rms, 'warm', false)
  assert.equal(sample(0, 0.003), undefined)
  assert.equal(motion.level, 0)
  assert.equal(sample(40, 0.1)?.kind, 'up-nod')
  assert.equal(sample(200, 0), undefined)
  assert.equal(sample(400, 0.12), undefined)
  assert.equal(sample(1600, 0.1), undefined)
  assert.equal(sample(1650, 0.01), undefined)
  assert.equal(sample(1800, 0.1)?.kind, 'lean-in')
  assert.equal(sample(5000, 0), undefined)
  assert.equal(motion.level, 0)
})

test('the meter adapts to quieter phrases and stays in the Visi voice range', () => {
  const motion = new SpeechMotion()
  const sample = (ms: number, rms: number) => motion.sample(ms, rms, 'warm', true)
  assert.equal(sample(0, 1)?.kind, 'tilt')
  assert(motion.level > 0.9 && motion.level <= 1)
  sample(200, 0)
  assert.equal(sample(6000, 0.03)?.kind, 'up-nod')
  assert(motion.level > 0.7 && motion.level <= 1)
})

test('every mood gets varied, valid Visi gestures and a new turn starts fresh', () => {
  for (const mood of moods) {
    const motion = new SpeechMotion()
    const first = motion.sample(0, 0.08, mood, false)
    motion.sample(600, 0, mood, false)
    const second = motion.sample(1500, 0.09, mood, false)
    assert(first && second)
    assert(ACCENT_NAMES.includes(first.kind) && ACCENT_NAMES.includes(second.kind))
    assert.notEqual(first.kind, second.kind)
    assert.deepEqual(new SpeechMotion().sample(0, 0.08, mood, false), first)
  }
})

test('the last audio frame releases speaking even if the clock rounds down', () => {
  const sources: { onended?: () => void }[] = []
  const audio = {
    currentTime: 0,
    createAnalyser: () => ({ connect() {} }),
    createBuffer: () => ({ duration: 0.1, copyToChannel() {} }),
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start() {}, onended: undefined }
      sources.push(source)
      return source
    },
  }
  const player = new StreamPlayer(audio as unknown as AudioContext)
  const drained: number[] = []
  player.onDrained = () => drained.push(player.queuedSeconds)
  player.enqueue(new Float32Array(2400), 24000)
  player.enqueue(new Float32Array(2400), 24000)
  audio.currentTime = 0.139
  sources[0].onended!()
  assert(player.queuedSeconds > 0)
  audio.currentTime = 0.239
  sources[1].onended!()
  assert.deepEqual(drained, [0])
})
