import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

// Use the browser Cache API for the same-origin, versioned static ONNX files.
env.allowLocalModels = false
env.remoteHost = location.origin + '/models/'
env.remotePathTemplate = '{model}/'
env.useBrowserCache = true
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = location.origin + '/runtime/'
wasm.numThreads = 1

let transcribe: AutomaticSpeechRecognitionPipeline
type Request = { id: number; rate: number; pcm: Float32Array; type: 'final' | 'partial' }
let running = false
let waiting: Request | undefined
const send = (message: object) => self.postMessage(message)

async function prepare() {
  const progress = new Map<string, number>()
  transcribe = await pipeline('automatic-speech-recognition', 'turaco-asr-wes-base', {
    dtype: 'q8',
    device: 'wasm',
    progress_callback(event) {
      if (event.status === 'progress') {
        progress.set(event.file, event.loaded)
        send({ type: 'progress', bytes: [...progress.values()].reduce((a, b) => a + b, 0) })
      }
    },
  })
  send({ type: 'ready' })
}

function resample(input: Float32Array, rate: number) {
  if (rate === 16000) return input
  const factor = rate / 16000
  const output = new Float32Array(Math.floor(input.length / factor))
  for (let i = 0; i < output.length; i++) {
    const start = Math.floor(i * factor)
    const end = Math.max(start + 1, Math.floor((i + 1) * factor))
    for (let j = start; j < end; j++) output[i] += input[j] / (end - start)
  }
  return output
}

// Skip stale previews when inference takes longer than one capture window.
async function processQueue() {
  running = true
  while (waiting) {
    const { id, type, rate } = waiting
    const pcm = resample(waiting.pcm, rate)
    waiting = undefined
    try {
      const result = await transcribe(pcm, {
        language: 'en',
        task: 'transcribe',
        max_new_tokens: Math.min(110, 12 + Math.ceil(pcm.length / 3000)),
      })
      const text = (Array.isArray(result) ? result[0] : result)?.text.trim()
      send({ type, id, text })
    } catch {
      if (type === 'final') send({ type: 'failed', id })
    }
  }
  running = false
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') {
    void prepare().catch((error) => {
      console.error('Unable to prepare Turaco ASR', error)
      send({ type: 'error' })
    })
  } else {
    waiting = data
    if (!running) void processQueue()
  }
}
