export type ModelPart = { file: string; bytes: number }

// Transformers.js checks the content length and cancels that response before
// downloading a graph. Do not fetch a single part until a reader asks for bytes.
export function modelResponse(url: URL, parts: ModelPart[], request = fetch) {
  const size = parts.reduce((total, part) => total + part.bytes, 0)
  const abort = new AbortController()
  let index = 0
  let remaining = 0
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        while (!abort.signal.aborted) {
          if (!reader) {
            const part = parts[index++]
            if (!part) return controller.close()
            const response = await request(new URL(part.file, url), {
              credentials: 'omit',
              signal: abort.signal,
            })
            if (!response.ok || !response.body) throw new Error('Missing transcription model part')
            reader = response.body.getReader()
            remaining = part.bytes
          }
          const { value, done } = await reader.read()
          if (done) {
            if (remaining) throw new Error('Incomplete transcription model part')
            reader = undefined
            continue
          }
          remaining -= value.length
          if (remaining < 0) {
            abort.abort()
            throw new Error('Oversized transcription model part')
          }
          controller.enqueue(value)
          return
        }
      },
      cancel() {
        abort.abort()
      },
    },
    { highWaterMark: 0 },
  )
  return new Response(stream, {
    headers: { 'Content-Length': String(size), 'Content-Type': 'application/octet-stream' },
  })
}
