import type { SavedMessage } from './history.ts'
import type { Message } from './conversation.ts'

export function welcome(history: Message[], hour: number, variant = 0) {
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  const returning = history.some((m, i) => m.role === 'assistant' && history[i - 1]?.role === 'user')
  const greetings = [
    'Eh, you don call me again!',
    'I glad say you don come back!',
    'E sweet me say you call again!',
  ]
  const question =
    part === 'morning'
      ? 'How you sleep?'
      : part === 'afternoon'
        ? 'How ya day di go?'
        : 'How ya day be today?'
  return {
    part,
    returning,
    salutation: 'Good ' + part + '!',
    intro: returning ? greetings[variant % greetings.length] : 'Na Helen dis.',
    question,
  }
}

// Require a short phrase the caller actually said before using it out loud.
export function followUp(history: Message[], selection: string, fallback: string, variant = 0) {
  const match = selection.trim().match(/^(ASK|PLAN) ([\p{L}-]+(?: [\p{L}-]+){0,4})$/iu)
  if (!match) return fallback
  const [, intent, topic] = match
  if (
    /groq|vercel|hosting|server|password|address|phone|bank|health|money|secret|email|diagnos|medical|deploy/i.test(
      topic,
    )
  )
    return fallback
  if (
    topic.length > 45 ||
    !history.some((m) => m.role === 'user' && m.content.toLowerCase().includes(topic.toLowerCase()))
  )
    return fallback
  if (intent.toUpperCase() === 'PLAN')
    return variant ? `How far with dat ${topic} wey we bin tok about?` : `How dat ${topic} matter di go?`
  return variant ? `You still wan sabi more about ${topic}?` : `Weti you wan know again about ${topic}?`
}

export function familiarTopic(history: Message[]) {
  const last = history.findLast((m) => m.role === 'user')?.content ?? ''
  const topic = last.match(
    /\b((?:project )?turaco|fako|guitar|piano|football|basketball|music|corn|maize|tomatoes|plantain|jollof rice|ndole|photography|drawing|gardening)\b/i,
  )?.[0]
  if (!topic) return ''
  return (
    (/\b(wan|want|learn|play|plant|cook|practice|practise|grow)\b/i.test(last) ? 'PLAN ' : 'ASK ') + topic
  )
}

export function memoryBank(history: SavedMessage[]) {
  const bank: string[] = []
  const last = history.findLast((m) => m.role === 'user')
  for (let i = history.length - 2; i >= 0 && bank.length < 4; i--) {
    const m = history[i]
    if (m.role !== 'user' || history[i + 1].role !== 'assistant') continue
    if (m.callId !== last?.callId) break
    const topic = m.topic ?? familiarTopic([m])
    if (typeof topic === 'string' && !bank.includes(topic) && followUp([m], topic, '')) bank.push(topic)
  }
  return bank
}
