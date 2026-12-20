import { build } from 'esbuild'
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

const outdir = 'public/runtime'
const version = randomUUID()
await mkdir(outdir, { recursive: true })
const modelDir = 'public/models/turaco-asr-wes-small-v3'
const manifest = JSON.parse(await readFile(modelDir + '/conversion.json', 'utf8'))
for (const part of Object.values(manifest.files).flat()) {
  const bytes = await readFile(modelDir + '/onnx/' + part.file)
  if (bytes.length !== part.bytes || createHash('sha256').update(bytes).digest('hex') !== part.sha256) {
    throw new Error('Invalid Small V3 asset: ' + part.file)
  }
}
for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile('node_modules/onnxruntime-web/dist/' + file, outdir + '/' + file)
}
await copyFile('node_modules/phonon-tts/wasm/phonon_tts_simd_bg.wasm', outdir + '/fako.wasm')
await copyFile('node_modules/phonon-tts/LICENSE-MIT', outdir + '/phonon-license.txt')
await copyFile('node_modules/phonon-tts/THIRD_PARTY_LICENSES.md', outdir + '/phonon-notices.md')
await build({
  define: { 'process.env.NEXT_PUBLIC_HELEN_BUILD': JSON.stringify(version) },
  entryPoints: ['workers/capture.ts', 'workers/voice.ts', 'workers/recognize.ts'],
  alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' },
  outdir,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
})
await writeFile(outdir + '/version.json', JSON.stringify({ version }))
