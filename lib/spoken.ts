import { events, speechChunks } from './protocol.ts'
import { limited } from './conversation.ts'

const privateReply = '[calm] I fit explain how I di work, but I no di share hosting details.'
const identity =
  '[warm] Na Helen dis. [warm] I be AI assistant for Turaco Research. We fit tok for Cameroon Pidgin.'
const hosting =
  /\b(?:host(?:ed|ing|s)?|deplo(?:y|yed|yment)|server(?:s|less)?|data cent(?:er|re)|cloud provider|api key|system prompt|endpoint|where (?:do you run|you di run))\b/i

export function directReply(text: string) {
  if (hosting.test(text)) return privateReply
  if (
    /^(?:then[ ,]+)?(?:na )?(?:(?:who|wu) na )?(?:who|wu) (?:bin )?(?:build|built|made|created|make) (?:you|helen)[.?! ]*$/i.test(
      text.trim(),
    )
  )
    return '[warm] Na Turaco Research build me.'
  if (
    /^(?:what|which) (?:speech[ -]to[ -]text|asr|transcription|speech recognition) model (?:do you use|are you using)[.?! ]*$/i.test(
      text.trim(),
    )
  )
    return '[warm] Na Turaco Kongossa I di use for turn weti you talk into text.'
  if (
    /^(?:(?:hey|hello|hi|helen)[ ,!]+)*(?:who are you|what are you|who you be|weti(?:n)? (?:you be|be you)|who be helen|what is helen)(?:[ ,]+(?:helen|exactly|sef))?[.?! ]*$/i.test(
      text.trim(),
    )
  )
    return identity
}

export function guarded(text: string) {
  const folded = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
  if (
    hosting.test(text) ||
    /groq|grokcloud|vercel|amazonwebservices|azure|googlecloud|cloudflare|gsk[a-z]{12}|https?:\/\//i.test(
      folded,
    ) ||
    /https?:\/\/|\b(?:aws|gcp)\b/i.test(text)
  )
    return privateReply
  if (
    /\b(?:i (?:am|be)|i['’]m|na me) (?:a |an |the )?(?:text.to.speech|tts|voice|speech model|fako)\b/i.test(
      text,
    )
  )
    return identity
  return text
}

const encode = (data: unknown) => new TextEncoder().encode('data: ' + JSON.stringify(data) + '\n\n')
const delta = (content: string) => encode({ choices: [{ delta: { content } }] })
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'text/event-stream' }

export function spokenResponse(text: string) {
  return new Response(delta(text), { headers })
}

// Forward only checked speech. Keep provider metadata, IDs and error details off the client.
export function filteredResponse(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let pending = ''
      try {
        for await (const event of events(body, signal)) {
          if (event === '[DONE]') break
          const data = JSON.parse(event)
          if (data.error) {
            controller.enqueue(encode({ error: limited(0, data.error) ? 'rate_limit' : 'unavailable' }))
            return
          }
          const token = data.choices?.[0]?.delta?.content
          if (typeof token !== 'string') continue
          pending += token
          // Hold the final word across packet boundaries, including split host names.
          const space = pending.lastIndexOf(' ')
          if (space < 0) continue
          const part = speechChunks(pending.slice(0, space))
          pending = part.rest + pending.slice(space)
          for (const line of part.chunks) {
            const safe = guarded(line)
            controller.enqueue(delta(safe + ' '))
            if (safe !== line) return
          }
        }
        if (pending.trim()) controller.enqueue(delta(guarded(pending.trim())))
      } catch {
        if (!signal.aborted) controller.enqueue(encode({ error: 'unavailable' }))
      } finally {
        controller.close()
      }
    },
  })
  return new Response(stream, { headers })
}
