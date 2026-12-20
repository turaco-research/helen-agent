import manifest from '../public/models/turaco-asr-wes-small-v3/conversion.json'
import { modelResponse, type ModelPart } from './asr-assets'
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

// Use the browser Cache API for the same-origin, versioned static ONNX files.
env.allowLocalModels = false
env.remoteHost = location.origin + '/models/'
env.remotePathTemplate = '{model}/'
env.useBrowserCache = true
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = location.origin + '/runtime/'

const models: Record<string, ModelPart[]> = manifest.files
env.fetch = async (input, init) => {
  const url = new URL(input, location.origin)
  const parts = models[url.pathname.split('/').pop()!]
  return parts ? modelResponse(url, parts) : fetch(input, init)
}

let transcribe: AutomaticSpeechRecognitionPipeline
type Request = { id: number; rate: number; pcm: Float32Array; type: 'final' | 'partial' }
// A turn is append-only. Equal sample counts within the same turn mean
// the capture worklet confirmed the exact preview it sent during silence.
let preview: { id: number; samples: number; text: string } | undefined
let running = false
let waiting: Request | undefined
const send = (message: object) => self.postMessage(message)

async function prepare() {
  const progress = new Map<string, number>()
  transcribe = await pipeline('automatic-speech-recognition', 'turaco-asr-wes-small-v3', {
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
    const samples = waiting.pcm.length
    if (type === 'final' && preview?.id === id && preview.samples === samples) {
      send({ type, id, text: preview.text })
      preview = undefined
      waiting = undefined
      continue
    }
    preview = undefined
    const pcm = resample(waiting.pcm, rate)
    waiting = undefined
    try {
      // Right-pad short turns instead of running the full 30-second encoder.
      const windowSeconds = Math.min(30, Math.ceil(pcm.length / 16000) + 1)
      transcribe.processor.feature_extractor!.config.n_samples = windowSeconds * 16000
      const result = await transcribe(pcm, {
        num_beams: 1,
        language: 'en',
        task: 'transcribe',
        max_new_tokens: Math.min(110, 12 + Math.ceil(pcm.length / 3000)),
      })
      const text = (Array.isArray(result) ? result[0] : result)?.text.trim()
      if (type === 'partial' && text) preview = { id, samples, text }
      send({ type, id, text })
    } catch {
      if (type === 'final') send({ type: 'failed', id })
    }
  }
  running = false
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') {
    if (data.version && data.version !== process.env.NEXT_PUBLIC_HELEN_BUILD) {
      send({ type: 'update' })
      return
    }
    wasm.numThreads =
      !data.singleThread && self.crossOriginIsolated && typeof Worker !== 'undefined'
        ? Math.min(navigator.hardwareConcurrency || 1, 4)
        : 1
    // A nested worker can fail without notifying the parent in some browsers.
    wasm.initTimeout = wasm.numThreads > 1 ? 20000 : 0
    void prepare().catch((error) => {
      console.error('Unable to prepare Turaco ASR', error)
      send({ type: 'error' })
    })
  } else {
    waiting = data
    if (!running) void processQueue()
  }
}
