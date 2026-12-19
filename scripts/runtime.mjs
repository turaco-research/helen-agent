import { build } from 'esbuild'
import { copyFile, mkdir, stat } from 'node:fs/promises'

const outdir = 'public/runtime'
await mkdir(outdir, { recursive: true })
for (const name of ['encoder_model', 'decoder_model_merged']) {
  await stat('public/models/turaco-asr-wes-base/onnx/' + name + '_quantized.onnx').catch(() => {
    throw new Error('Missing local speech model. Run npm run models before starting Helen.')
  })
}
for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile('node_modules/onnxruntime-web/dist/' + file, outdir + '/' + file)
}
await copyFile('node_modules/phonon-tts/wasm/phonon_tts_simd_bg.wasm', outdir + '/fako.wasm')
await copyFile('node_modules/phonon-tts/LICENSE-MIT', outdir + '/phonon-license.txt')
await copyFile('node_modules/phonon-tts/THIRD_PARTY_LICENSES.md', outdir + '/phonon-notices.md')
await build({
  entryPoints: ['workers/capture.ts', 'workers/voice.ts', 'workers/recognize.ts'],
  alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' },
  outdir,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
})
