/** Schedule Fako's PCM frames on the audio clock. Meter the actual output for Visi. */
export class StreamPlayer {
  private nodes = new Set<AudioBufferSourceNode>()
  private next = 0
  private context: AudioContext
  private meter: AnalyserNode
  private wave = new Float32Array(1024)
  onDrained = () => {}

  constructor(context: AudioContext) {
    this.context = context
    this.meter = context.createAnalyser()
    this.meter.fftSize = this.wave.length
    this.meter.connect(context.destination)
  }

  get queuedSeconds() {
    return Math.max(0, this.next - this.context.currentTime)
  }
  get rms() {
    this.meter.getFloatTimeDomainData(this.wave)
    let sum = 0
    for (const value of this.wave) sum += value * value
    return Math.sqrt(sum / this.wave.length)
  }

  enqueue(pcm: Float32Array<ArrayBuffer>, sampleRate: number) {
    const buffer = this.context.createBuffer(1, pcm.length, sampleRate)
    buffer.copyToChannel(pcm, 0)
    const node = this.context.createBufferSource()
    node.buffer = buffer
    node.connect(this.meter)
    this.nodes.add(node)
    const start = Math.max(this.context.currentTime + 0.04, this.next)
    this.next = start + buffer.duration
    node.onended = () => {
      this.nodes.delete(node)
      node.disconnect()
      if (!this.nodes.size) {
        // The last ended event can arrive before currentTime reaches the
        // fractional scheduled end. Nothing is left to wake settle() again.
        this.next = 0
        this.onDrained()
      }
    }
    node.start(start)
  }

  stop() {
    for (const node of this.nodes) {
      node.onended = null
      node.stop()
      node.disconnect()
    }
    this.nodes.clear()
    this.next = 0
  }
}
