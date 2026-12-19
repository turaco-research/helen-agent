/** @type {import('next').NextConfig} */
const config = {
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  reactStrictMode: true,
  // Shared WebAssembly memory for multi-threaded browser transcription.
  async headers() {
    return [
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
