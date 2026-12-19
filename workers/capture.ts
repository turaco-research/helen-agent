import { VoiceActivity } from '../lib/vad'
// AudioWorklet globals are separate from Window's DOM types.
declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare class AudioWorkletProcessor {
  port: MessagePort
}
class Capture extends AudioWorkletProcessor {
  private vad = new VoiceActivity()
  private pre: Float32Array[] = []
  private frames: Float32Array[] = []
  private enabled = false
  private nextPreview = 0
  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      this.enabled = data.enabled
      this.vad.reset()
      this.frames = []
      this.pre = []
    }
  }
  process(inputs: Float32Array[][]) {
    const input = inputs[0]?.[0]
    if (!this.enabled || !input) return true
    const frame = new Float32Array(input)
    const rms = Math.sqrt(frame.reduce((sum, x) => sum + x * x, 0) / frame.length)
    const active = this.vad.active
    const event = this.vad.process(rms, (frame.length / sampleRate) * 1000)
    if (!active) {
      this.pre.push(frame)
      while (this.pre.length * frame.length > sampleRate * 0.45) this.pre.shift()
    } else this.frames.push(frame)
    if (event === 'start') {
      this.nextPreview = 2.4
      this.frames = this.pre
      this.pre = []
      this.port.postMessage({ type: 'start' })
    }
    const seconds = (this.frames.length * frame.length) / sampleRate
    if (event === 'end' || (seconds >= this.nextPreview && this.vad.active)) {
      this.nextPreview = seconds + 3
      const size = this.frames.reduce((sum, part) => sum + part.length, 0)
      const pcm = new Float32Array(size)
      let offset = 0
      for (const part of this.frames) {
        pcm.set(part, offset)
        offset += part.length
      }
      if (event === 'end') this.frames = []
      this.port.postMessage({ type: event === 'end' ? 'final' : 'partial', pcm }, [pcm.buffer])
    }
    return true
  }
}
registerProcessor('turaco-capture', Capture)
