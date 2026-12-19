/** @type {import('next').NextConfig} */
const config = {
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  reactStrictMode: true,
  outputFileTracingExcludes: { '/api/helen': ['./public/models/**/*', './.cache/**/*'] },
}
export default config
