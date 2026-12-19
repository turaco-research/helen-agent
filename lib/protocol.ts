/** Speak the first clause early; cap chunks so the local voice never gets a long paragraph. */
export function speechChunks(text: string, flush = false): { chunks: string[]; rest: string } {
  const chunks: string[] = []
  let rest = text
  while (rest.length) {
    const boundary = [...rest.matchAll(/[.!?;:,](?=\s|$)/g)].find(
      (match) => /[.!?]/.test(match[0]) || match.index >= 36,
    )
    let end = boundary ? boundary.index + 1 : 0
    if (rest.length > 100 && (!end || end > 100)) end = Math.max(0, rest.lastIndexOf(' ', 100)) || 100
    if (end <= 0) break
    chunks.push(rest.slice(0, end).trim())
    rest = rest.slice(end).trimStart()
  }
  if (flush && rest.trim()) {
    chunks.push(rest.trim())
    rest = ''
  }
  return { chunks, rest }
}

/** Decode SSE across partial packets, CRLF boundaries and split UTF-8 characters. */
export async function* events(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true })
      let match: RegExpExecArray | null
      while ((match = /\r?\n\r?\n/.exec(pending))) {
        const block = pending.slice(0, match.index)
        pending = pending.slice(match.index + match[0].length)
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).replace(/^ /, ''))
          .join('\n')
        if (data) yield data
      }
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
