import { existsSync, readFileSync } from 'node:fs'

// Build platforms can inspect this config before the runtime assets are generated.
const metadata = new URL('./public/runtime/version.json', import.meta.url)
const version = existsSync(metadata) ? JSON.parse(readFileSync(metadata, 'utf8')).version : ''

/** @type {import('next').NextConfig} */
const config = {
  devIndicators: false,
  env: { NEXT_PUBLIC_HELEN_BUILD: version },
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  reactStrictMode: true,
  // Shared WebAssembly memory for multi-threaded browser transcription.
  async headers() {
    return [
      {
        source: '/runtime/version.json',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
    ]
  },
  outputFileTracingExcludes: { '/api/helen': ['./public/models/**/*', './.cache/**/*'] },
}
export default config
