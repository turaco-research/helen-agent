import init, { Model } from 'phonon-tts/raw'
import { openModelCache, readModelAsset } from './model-cache'

const release =
  'https://huggingface.co/turaco-research/turaco-fako-tts-wes/resolve/cd9aee50f3a07f450d7e9304896cb39615e8837b/'
const files = [
  { url: release + 'browser/model.q8.gguf', bytes: 177252320 },
  { url: release + 'tokenizer.json', bytes: 245020 },
  { url: release + 'browser/config.json', bytes: 1210 },
  { url: release + 'voice.safetensors', bytes: 2361136 },
]
let model: Model
let speaker: number
let revision = 0
let acknowledge: (() => void) | undefined
const send = (msg: object, transfer: Transferable[] = []) => self.postMessage(msg, { transfer })

async function load() {
  const cache = await openModelCache()
  let bytes = 0
  const assets = await Promise.all(
    files.map((file) =>
      readModelAsset(
        file,
        (update) => {
          bytes += update.bytes
          send({ type: 'progress', bytes })
        },
        { cache, fetch },
      ),
    ),
  )
  const [weights, tokenizer, config, voice] = assets.map((asset) => asset.bytes)
  await init({ module_or_path: '/runtime/fako.wasm' })
  model = await Model.load(weights, tokenizer, config, 'q8', 'none', 'none', undefined, 'cpu')
  speaker = model.add_voice(voice)
  send({ type: 'ready' })
}

async function generate(text: string, id: number, greeting: boolean) {
  const current = revision
  let samples = 0
  model.start_generation(
    speaker,
    text,
    0.7,
    greeting ? 3408n : BigInt(crypto.getRandomValues(new Uint32Array(1))[0]),
  )
  while (model.next_chunk() !== undefined) {
    for (;;) {
      const frame = (await model.generation_step()) as Float32Array | undefined
      if (current !== revision) return
      if (!frame) break
      samples += frame.length
      if (samples > model.sample_rate() * 25 || !frame.every(Number.isFinite))
        throw new Error('Invalid audio')
      await new Promise<void>((resolve) => {
        acknowledge = resolve
        send({ type: 'frame', id, pcm: frame, rate: model.sample_rate() }, [frame.buffer])
      })
      if (current !== revision) return
    }
  }
  if (!samples) throw new Error('Missing audio')
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    if (data.version && data.version !== process.env.NEXT_PUBLIC_HELEN_BUILD) {
      send({ type: 'update' })
      return
    }
    try {
      await load()
    } catch {
      send({ type: 'error' })
    }
  } else if (data.type === 'stream') {
    try {
      await generate(data.text, data.id, data.greeting)
    } catch {
      send({ type: 'failed', id: data.id })
    } finally {
      send({ type: 'available' })
    }
  } else {
    if (data.type === 'cancel') {
      revision++
      model?.stop_generation()
    }
    acknowledge?.()
    acknowledge = undefined
  }
}
