import init, { Model } from 'phonon-tts/raw'
import { readFileSync as read, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { wav } from './wav.ts'

const base = '.cache/fako/'
mkdirSync(base + 'browser', { recursive: true })
const release =
  'https://huggingface.co/turaco-research/turaco-fako-tts-wes/resolve/cd9aee50f3a07f450d7e9304896cb39615e8837b/'
async function asset(file) {
  if (!existsSync(base + file)) {
    const response = await fetch(release + file)
    if (!response.ok) throw new Error('Failed to download ' + file)
    writeFileSync(base + file, new Uint8Array(await response.arrayBuffer()))
  }
  return read(base + file)
}
await init({ module_or_path: read(new URL(import.meta.resolve('phonon-tts/wasm/phonon_tts_simd_bg.wasm'))) })
const [weights, tokenizer, config, voice] = await Promise.all(
  ['browser/model.q8.gguf', 'tokenizer.json', 'browser/config.json', 'voice.safetensors'].map(asset),
)
const model = await Model.load(weights, tokenizer, config, 'q8', 'none', 'none', undefined, 'cpu')
const speaker = model.add_voice(voice)
for (const [file, text] of [['public/helen.wav', 'Hello, na Helen dis. How you di do today?']]) {
  const pcm = []
  for (const phrase of text.split(/(?<=\.) /)) {
    model.start_generation(speaker, phrase, 0.7, 3408n)
    while (model.next_chunk() !== undefined) {
      for (let frame; (frame = await model.generation_step());) pcm.push(...frame)
    }
  }
  writeFileSync(file, new Uint8Array(await wav(new Float32Array(pcm), model.sample_rate()).arrayBuffer()))
  console.log(file, pcm.length / model.sample_rate())
}
