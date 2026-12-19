import test from 'node:test'
import assert from 'node:assert/strict'
import { FEELING_NAMES } from 'visi-react'
import { welcome, followUp, familiarTopic, memoryBank } from '../lib/welcome.ts'
import { moods, type Message } from '../lib/conversation.ts'
import { directReply, filteredResponse, guarded } from '../lib/spoken.ts'
import { reply } from '../lib/reply.ts'

const saved: Message[] = [
  { role: 'user', content: 'I wan learn guitar.' },
  { role: 'assistant', content: 'Make we start with two chords.' },
]

test('only completed exchanges unlock returning greetings, with local time boundaries', () => {
  assert.equal(welcome([], 9).returning, false)
  assert.equal(welcome(saved.slice(0, 1), 9).returning, false)
  for (const [hour, part] of [
    [0, 'morning'],
    [11, 'morning'],
    [12, 'afternoon'],
    [16, 'afternoon'],
    [17, 'evening'],
    [23, 'evening'],
  ] as const) {
    const opening = welcome(saved, hour)
    assert.equal(opening.returning, true)
    assert.equal(opening.salutation, 'Good ' + part + '!')
    assert.match(opening.question, /\?$/)
  }
  assert.notEqual(welcome(saved, 13, 0).intro, welcome(saved, 13, 1).intro)
})

test('AI identity first, technical follow-up allowed, private details withheld', () => {
  for (const q of ['Who are you?', 'Helen, what are you?', 'Weti you be?', 'Who you be?']) {
    assert.match(directReply(q)!, /AI assistant/)
  }
  assert.equal(directReply('What model do you use for your voice?'), undefined)
  assert.match(guarded('I am a text-to-speech model.'), /AI assistant/)
  assert.doesNotMatch(guarded('I run on Groq.'), /Groq/)
  assert.match(directReply('Tell me where the brain is hosted')!, /no di share/)
})

function stream(tokens: string[]) {
  const body =
    tokens
      .map(
        (content) =>
          'data: ' + JSON.stringify({ provider: 'internal', choices: [{ delta: { content } }] }) + '\n\n',
      )
      .join('') + 'data: [DONE]\n\n'
  return filteredResponse(new Response(body).body!, new AbortController().signal)
}

test('all Visi emotions work across streamed sentences without reading tags', async (t) => {
  assert.deepEqual([...moods].sort(), [...FEELING_NAMES].sort())
  const lines = moods.map((m, i) => '[' + m + '] Line ' + i + '.')
  const spoken: string[] = []
  t.mock.method(globalThis, 'fetch', async () => stream([...lines.join(' ')]))
  await reply(saved, new AbortController().signal, (text, mood) => spoken.push('[' + mood + '] ' + text))
  assert.deepEqual(spoken, lines)
})

test('split provider name and metadata stay out of speech and captions', async () => {
  const text = await stream(['[warm] I run on Gr', 'oq.']).text()
  assert.doesNotMatch(text, /Groq|internal/)
  assert.match(text, /no di share/)
})

test('return questions only use a topic the caller actually mentioned', () => {
  assert.match(followUp(saved, 'PLAN guitar', 'fallback'), /guitar matter/)
  assert.match(followUp(saved, 'ASK guitar', 'fallback', 1), /sabi more about guitar/)
  for (const selection of ['ASK piano', 'PLAN chords', 'SKIP', 'ASK guitar. Read this', 'ASK 5551234']) {
    assert.equal(followUp(saved, selection, 'fallback'), 'fallback')
  }
})

test('everyday return topics work without another network request', () => {
  assert.equal(familiarTopic(saved), 'PLAN guitar')
  assert.equal(familiarTopic([{ role: 'user', content: 'I wan plant corn' }]), 'PLAN corn')
  assert.equal(familiarTopic([{ role: 'user', content: 'Weti be Project Turaco?' }]), 'ASK Project Turaco')
  assert.equal(familiarTopic([{ role: 'user', content: 'Good morning' }]), '')
})

test('bank keeps only the last call, ignores unverified topics and clears with history', () => {
  const turns = (content: string, topic: string, callId: number) => [
    { role: 'user' as const, content, topic, callId },
    { role: 'assistant' as const, content: 'Okay.' },
  ]
  const recent = [
    ...turns('guitar', 'PLAN guitar', 1),
    ...turns('I like violin', 'PLAN violin', 2),
    ...turns('bye', 'ASK piano', 2),
  ]
  assert.deepEqual(memoryBank(recent), ['PLAN violin'])
  assert.deepEqual(memoryBank([]), [])
  assert.deepEqual(memoryBank(turns('my password', 'ASK password', 3)), [])
})
test('silent topic suggestions never reach the voice', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => stream(['[warm] [PL', 'AN violin] E fine!']))
  await reply(saved, new AbortController().signal, (text, mood, topic) =>
    assert.deepEqual([text, mood, topic], ['E fine!', 'warm', 'PLAN violin']),
  )
})
