export type ModelPart = { file: string; bytes: number }

// Present one normal ONNX response to Transformers.js, including for its Cache API.
// Stream sequentially so the browser never needs a second complete copy to join parts.
export function modelResponse(url: URL, parts: ModelPart[], request = fetch) {
  const size = parts.reduce((total, part) => total + part.bytes, 0)
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const part of parts) {
        const response = await request(new URL(part.file, url), { credentials: 'omit' })
        if (!response.ok || !response.body) throw new Error('Missing transcription model part')
        const reader = response.body.getReader()
        let remaining = part.bytes
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          remaining -= value.length
          if (remaining < 0) throw new Error('Oversized transcription model part')
          controller.enqueue(value)
        }
        if (remaining) throw new Error('Incomplete transcription model part')
      }
      controller.close()
    },
  })
  return new Response(stream, {
    headers: { 'Content-Length': String(size), 'Content-Type': 'application/octet-stream' },
  })
}
