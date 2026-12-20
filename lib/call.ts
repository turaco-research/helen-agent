import { CALL_SECONDS, trafficMessage, type Message } from './conversation.ts'
import { Busy, reply, type Mood } from './reply.ts'
import { welcome, followUp, familiarTopic, memoryBank } from './welcome.ts'
import { restore, remember } from './history.ts'
import { version } from './version.ts'
import { StreamPlayer } from './stream-player.ts'

type SpeechWorker = 'asr' | 'voice'
type Phase = 'idle' | 'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'ended'
type Line = { text: string; mood: Mood; id: number; topic?: string }
export const initial = {
  phase: 'idle' as Phase,
  elapsed: 0,
  progress: 0,
  muted: false,
  detail: '',
  heard: '',
  caption: '',
  mood: 'warm' as Mood,
  title: '',
  retryAt: 0,
  updateRequired: false,
}
export type View = typeof initial

export class Call {
  private view = { ...initial }
  private closed = false
  private serial = 0
  private turn = 0
  private abort?: AbortController
  private context?: AudioContext
  private mic?: MediaStream
  private capture?: AudioWorkletNode
  private player?: StreamPlayer
  private asr?: Worker
  private voice?: Worker
  private recovering = false
  private playbackBlocked = false
  private echoTail?: ReturnType<typeof setTimeout>
  private clock?: ReturnType<typeof setInterval>
  private credit?: ReturnType<typeof setTimeout>
  private deadline?: ReturnType<typeof setTimeout>
  private timeout?: ReturnType<typeof setTimeout>
  private opened = 0
  private history = restore()
  private callId = Date.now()
  private openingQuestion = ''
  private pendingAudio?: Float32Array
  private queue: Line[] = []
  private speaking?: Line
  private busy = false
  private streaming = false
  private bytes = { voice: 0, asr: 0 }
  private update: (view: View) => void
  constructor(update: (view: View) => void) {
    this.update = update
  }
  get playbackRms() {
    return this.player?.rms ?? 0
  }

  private patch(change: Partial<View>) {
    if (this.closed) return
    this.view = { ...this.view, ...change }
    this.update(this.view)
  }

  async start() {
    this.patch({ phase: 'connecting', detail: 'Allow microphone access to start.' })
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
        this.end('Open this page in a current browser over HTTPS or localhost.', 'Microphone unavailable')
        return
      }
      this.context = new AudioContext({ latencyHint: 'interactive' })
      await this.context.resume()
      if (this.closed) return
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      if (this.closed) {
        mic.getTracks().forEach((t) => t.stop())
        return
      }
      this.mic = mic
      const track = mic.getAudioTracks()[0]
      track.onended = () => this.end('Reconnect your microphone and try again.', 'Microphone disconnected')
      track.enabled = false
      this.player = new StreamPlayer(this.context)
      this.player.onDrained = () => this.settle()
      this.patch({ detail: 'Getting Helen ready…' })
      this.deadline = setTimeout(
        () => this.end('Check your connection and try again.', 'Download paused'),
        300000,
      )
      // Avoid initializing both large WebAssembly models at the same time.
      await Promise.all([
        this.prepare('asr'),
        this.context.audioWorklet.addModule('/runtime/capture.js?v=' + version),
      ])
      if (this.closed) return
      await this.prepare('voice')
      if (this.closed) return
      clearTimeout(this.deadline)
      this.capture = new AudioWorkletNode(this.context, 'turaco-capture')
      this.capture.onprocessorerror = () =>
        this.end('Please call back to reconnect your microphone.', 'Audio stopped')
      this.capture.port.onmessage = ({ data }) => this.receive(data)
      this.context.createMediaStreamSource(mic).connect(this.capture).connect(this.context.destination)
      track.enabled = true
      this.capture.port.postMessage({ enabled: true })
      this.opened = Date.now()
      this.deadline = setTimeout(() => this.expire(), CALL_SECONDS * 1000)
      this.clock = setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.opened) / 1000)
        if (elapsed >= CALL_SECONDS) this.expire()
        else this.patch({ elapsed })
      }, 1000)
      this.patch({ phase: 'listening', detail: '', progress: 100 })
      this.greet()
    } catch (error) {
      if (
        error instanceof DOMException &&
        ['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error.name)
      ) {
        this.end(
          'Allow microphone access in your browser and check that your mic is connected.',
          'Helen needs your microphone',
        )
      } else {
        this.end('Check your connection and try calling again.', 'Couldn’t start the call')
      }
    }
  }

  private greet() {
    const opening = welcome(this.history, new Date().getHours(), Math.floor(Math.random() * 3))
    this.enqueue(opening.salutation, 'warm')
    this.enqueue(opening.intro, opening.returning ? 'delighted' : 'warm')
    if (!opening.returning) {
      this.enqueue(opening.question, 'curious')
      return
    }
    const [topic] = memoryBank(this.history)
    this.enqueue(followUp(this.history, topic ?? '', opening.question, Math.round(Math.random())), 'curious')
  }

  private async prepare(name: SpeechWorker, retry = false): Promise<void> {
    const script = name === 'asr' ? 'recognize' : 'voice'
    const label = name === 'asr' ? 'Speech recognition' : 'Helen’s voice'
    try {
      const url = '/runtime/' + script + '.js?v=' + version + (retry ? '&retry=1' : '')
      const worker = new Worker(url, { type: 'module' })
      this[name] = worker
      await new Promise<void>((resolve, reject) => {
        let ready = false
        const failure = () => {
          if (this.closed || worker !== this[name]) return
          worker.terminate()
          this[name] = undefined
          if (!ready) reject(new Error(label))
          else if (this.opened && !retry && !this.recovering) void this.recover(name)
          else this.end('Please call back to reconnect.', label + ' stopped')
        }
        worker.onerror = (event) => {
          event.preventDefault()
          failure()
        }
        worker.onmessageerror = failure
        worker.onmessage = ({ data }) => {
          if (this.closed || worker !== this[name]) return
          if (data.type === 'update') {
            this.patch({ updateRequired: true })
            this.end('Update to start your call.', 'A new version is available')
            resolve()
          } else if (data.type === 'error') failure()
          else if (data.type === 'progress') {
            this.bytes[name] = data.bytes
            const progress = Math.min(
              99,
              Math.floor((100 * (this.bytes.asr + this.bytes.voice)) / 437_000_000),
            )
            if (!this.opened && progress > this.view.progress) this.patch({ progress })
          } else if (data.type === 'ready') {
            ready = true
            resolve()
          } else if (name === 'asr') this.transcribed(data)
          else this.play(data)
        }
        worker.postMessage({ type: 'load', version, singleThread: retry })
      })
    } catch {
      if (this.closed) return
      this[name]?.terminate()
      this[name] = undefined
      if (retry) {
        this.end('Please check your connection and call again.', label + ' couldn’t start')
        return
      }
      this.patch({ detail: 'Reconnecting…' })
      await this.prepare(name, true)
    }
  }

  private async recover(name: SpeechWorker) {
    this.recovering = true
    this.interrupt()
    this.pendingAudio = undefined
    if (name === 'voice') this.busy = false
    this.capture?.port.postMessage({ enabled: false })
    this.patch({ phase: 'listening', heard: '', caption: '', detail: 'Reconnecting…' })
    await this.prepare(name, true)
    if (this.closed) return
    this.recovering = false
    this.syncCapture()
    this.patch({ detail: 'I’m back. Could you say that again?' })
  }

  private expire() {
    this.end('That’s two minutes. You can call Helen again anytime.')
  }

  private receive({ type, pcm }: { type: string; pcm: Float32Array }) {
    if (this.closed || this.view.muted || this.recovering || this.playbackBlocked) return
    if (Date.now() - this.opened >= CALL_SECONDS * 1000) {
      this.expire()
      return
    }
    if (type === 'start') {
      this.interrupt()
      this.patch({ phase: 'hearing', heard: '', caption: '', detail: '' })
      return
    }
    if (this.view.phase !== 'hearing') return
    const rate = this.context!.sampleRate
    // Keep a resumed phrase together until the first frame of Helen's answer.
    const previous = this.pendingAudio
    if (previous && previous.length + pcm.length <= rate * 21) {
      const both = new Float32Array(previous.length + pcm.length)
      both.set(previous)
      both.set(pcm, previous.length)
      pcm = both
    }
    if (type === 'final') {
      this.pendingAudio = pcm
      this.patch({ phase: 'thinking' })
      this.timeout = setTimeout(() => this.missed(), 20000)
    }
    this.asr?.postMessage({ type, id: this.turn, pcm, rate })
  }

  private transcribed({ id, type, text }: { id: number; type: string; text: string }) {
    if (this.turn !== id || this.closed) return
    if (type === 'partial') {
      if (this.view.phase === 'hearing') this.patch({ heard: text })
      return
    }
    clearTimeout(this.timeout)
    if (!text || type === 'failed') {
      this.missed()
      return
    }
    void this.ask(text)
  }

  private missed() {
    this.interrupt()
    this.pendingAudio = undefined
    this.patch({ phase: 'listening', detail: 'I didn’t catch that. Please say it again.' })
  }

  correct(text: string) {
    if (this.closed || !text.trim() || !this.opened) return
    this.interrupt()
    this.pendingAudio = undefined
    if (this.view.caption && this.history.at(-2)?.content === this.view.heard) {
      this.history.splice(-2)
      remember(this.history)
    }
    this.syncCapture()
    void this.ask(text.trim())
  }

  private async ask(text: string) {
    const id = this.turn
    const controller = new AbortController()
    this.abort = controller
    this.streaming = true
    const previous = this.history.slice()
    if (this.openingQuestion && previous.at(-1)?.role === 'assistant') {
      previous[previous.length - 1] = {
        role: 'assistant',
        content: (previous.at(-1)!.content + ' ' + this.openingQuestion).slice(-450),
      }
    }
    this.patch({ phase: 'thinking', heard: text, caption: '', detail: '' })
    try {
      await reply(
        [...previous, { role: 'user', content: text }],
        AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
        (line, mood, topic) => {
          if (!this.closed && id === this.turn) this.enqueue(line, mood, topic)
        },
      )
      if (this.closed || id !== this.turn) return
      this.streaming = false
      this.settle()
    } catch (error) {
      if (this.closed || id !== this.turn) return
      if (error instanceof Busy) {
        this.patch({ retryAt: Date.now() + error.seconds * 1000 })
        this.end(trafficMessage, 'Helen is busy')
      } else this.end('Please check your connection and try again.', 'The call was interrupted')
    }
  }

  private enqueue(text: string, mood: Mood, topic?: string) {
    const clean = text.replace(/\[[^\]]*\]|https?:\/\/\S+|[*#_`]/g, '').trim()
    if (!clean) return
    this.queue.push({ id: ++this.serial, text: clean, mood, topic })
    this.pump()
  }

  private pump() {
    if (this.busy || !this.queue.length || this.closed) return
    this.speaking = this.queue.shift()
    this.busy = true
    this.voice?.postMessage({ type: 'stream', ...this.speaking, greeting: !this.view.heard })
  }

  private play({
    type,
    id,
    pcm,
    rate,
  }: {
    type: string
    id: number
    pcm: Float32Array<ArrayBuffer>
    rate: number
  }) {
    if (type === 'available') {
      this.busy = false
      this.speaking = undefined
      this.pump()
      this.settle()
      return
    }
    const line = this.speaking
    if (!line || id !== line.id) return
    if (type === 'failed') {
      this.missed()
      return
    }
    if (this.context?.state !== 'running') {
      this.end('Your browser paused the audio. Call again to resume.', 'Audio paused')
      return
    }
    if (line.text) {
      // Reset the worklet's pre-roll before scheduling any sound on the speakers.
      clearTimeout(this.echoTail)
      this.playbackBlocked = true
      this.syncCapture()
    }
    this.player!.enqueue(pcm, rate)
    if (line.text) {
      this.pendingAudio = undefined
      const caption = [this.view.caption, line.text].filter(Boolean).join(' ')
      // Only remember turns whose playback actually started. Do not retain greetings.
      if (!this.view.heard && line.text.endsWith('?')) this.openingQuestion = line.text
      if (this.view.heard) {
        this.openingQuestion = ''
        if (!this.view.caption) {
          const caller: Message = { role: 'user', content: this.view.heard }
          const topic =
            familiarTopic([caller]) ||
            (line.topic && followUp([caller], line.topic, '') ? line.topic : undefined)
          this.history.push(
            { ...caller, callId: this.callId, topic },
            { role: 'assistant', content: caption },
          )
        } else this.history[this.history.length - 1].content = caption
        remember(this.history)
      }
      this.patch({ phase: 'speaking', caption, mood: line.mood })
      line.text = ''
    }
    this.credit = setTimeout(
      () => this.voice?.postMessage({ type: 'ack' }),
      Math.max(0, this.player!.queuedSeconds - 0.55) * 1000,
    )
  }

  private settle() {
    if (
      this.closed ||
      this.streaming ||
      this.busy ||
      this.queue.length ||
      this.player?.queuedSeconds ||
      this.view.phase !== 'speaking'
    )
      return
    this.releaseCapture()
    this.patch({ phase: 'listening' })
  }

  private syncCapture(muted = this.view.muted) {
    this.capture?.port.postMessage({ enabled: !muted && !this.recovering && !this.playbackBlocked })
  }

  private releaseCapture() {
    if (!this.playbackBlocked) return
    clearTimeout(this.echoTail)
    // Let speaker latency and room reflections decay before accepting the next turn.
    const latency = this.context?.outputLatency || 0
    this.echoTail = setTimeout(() => {
      this.playbackBlocked = false
      this.syncCapture()
    }, 320 + Math.min(500, latency * 1000))
  }

  stopSpeaking() {
    if (this.closed || this.view.phase !== 'speaking') return
    this.interrupt()
    this.patch({ phase: 'listening' })
  }

  private interrupt() {
    this.turn++
    clearTimeout(this.timeout)
    clearTimeout(this.credit)
    this.abort?.abort()
    this.streaming = false
    this.player?.stop()
    this.releaseCapture()
    this.speaking = undefined
    this.queue = []
    if (this.busy) this.voice?.postMessage({ type: 'cancel' })
  }

  mute() {
    const muted = !this.view.muted
    this.mic?.getAudioTracks().forEach((t) => {
      t.enabled = !muted
    })
    this.syncCapture(muted)
    if (this.view.phase === 'hearing') {
      this.interrupt()
      this.pendingAudio = undefined
      this.patch({ phase: 'listening', heard: '' })
    }
    this.patch({ muted })
  }

  end(detail = '', title = 'Call ended') {
    if (this.closed) return
    this.interrupt()
    clearTimeout(this.echoTail)
    clearInterval(this.clock)
    clearTimeout(this.deadline)
    this.capture?.port.close()
    this.capture?.disconnect()
    this.mic?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    this.voice?.terminate()
    this.asr?.terminate()
    if (this.context && this.context.state !== 'closed') void this.context.close()
    this.pendingAudio = undefined
    this.patch({ phase: 'ended', title, detail, muted: false, caption: '', heard: '' })
    this.closed = true
  }
}
